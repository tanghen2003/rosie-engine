// Rollback netplay for any GameModule with `restore`, independent of the transport.
//
// Each peer runs the whole game. The game's input for a frame is an array with one input
// per player (`players`, 2..8). A peer knows its own input (delayed by `inputDelay`
// frames, which hides that much latency) and predicts the others' by repeating the last
// one it knows. When a real input arrives that differs from what was predicted, the
// session goes back to the snapshot before that frame (GameHarness.rewindTo) and
// re-simulates to the present with what is now known. The game never sees predictions it
// keeps: once every input is known, the harness tape holds exactly the real inputs, so
// replays, Verify and golden tapes work as for a local game.
//
// The host moves messages: `send` gets plain data to deliver to every other peer (any
// order, duplicates and losses are fine: every message repeats the inputs not yet
// acknowledged), and `receive` takes what arrived. Call `tick(localInput)` once per logic
// frame. It refuses to run more than `maxRollback` frames ahead of the slowest peer's
// known input (returns false: the game waits). Every `checkEvery` frames the peers compare
// state hashes of frames whose inputs are all known; a difference calls `onDesync`.
//
// A wrong prediction can make `step` throw where the real input would not, so after a
// failed step the next tick tries that frame again from the last whole one.
//
// Rolling back re-presents the re-simulated frames to `output`, and snapshots are taken
// every frame with the output's own snapshot, so keep `present` and the output cheap.
import { GameHarness, GameModule, HarnessSnapshot, prepareGame } from './GameHarness.js';
import { stateHash } from './StateHash.js';

type RollbackMessage<Input> = {
  from: number;
  // The sender's inputs for frames start, start + 1, ...
  start: number;
  inputs: Input[];
  // acks[p]: the highest frame up to which the sender has every input of player p.
  acks: number[];
  // A state hash after a frame whose inputs were all known to the sender.
  check?: { frame: number; hash: string };
};

type RollbackOptions<State, Event, Output, Input, Start = number> = {
  game: GameModule<State, Event, Output, Input[], Start>;
  output: Output;
  start: Start;
  players: number;
  // This peer's player index (0..players-1).
  local: number;
  // Input of a player before their first known input.
  idleInput: Input;
  // Frames between sampling local input and using it (default 2).
  inputDelay?: number;
  // Most frames a prediction may be undone (default 8).
  maxRollback?: number;
  // State hashes are compared every this many frames (default 30; 0 turns checks off).
  checkEvery?: number;
  send: (message: RollbackMessage<Input>) => void;
  onDesync?: (info: { frame: number; local: string; remote: string; from: number }) => void;
};

type RollbackStats = {
  // Rollbacks done, and frames re-simulated by them.
  rollbacks: number;
  resimulated: number;
  // Ticks that waited for a peer.
  stalls: number;
  // Hash checks that matched (one per peer and check frame).
  checks: number;
};

class RollbackSession<State, Event, Output, Input, Start = number> {
  private readonly h: GameHarness<State, Event, Output, Input[], Start>;
  // known[p].get(f): player p's input for frame f (frames count from 1).
  private readonly known: Map<number, Input>[];
  // confirmed[p]: every input of player p up to this frame is known.
  private readonly confirmed: number[];
  // The newest input known for each player (for predictions past `confirmed`).
  private readonly latest: { frame: number; input: Input }[];
  // ackFrom[q]: what peer q has acknowledged of our inputs.
  private readonly ackFrom: number[];
  // Snapshots after frame f (from the oldest frame a rollback may need).
  private readonly snaps = new Map<number, HarnessSnapshot<Input[], Start>>();
  // Earliest frame whose used input turned out wrong (Infinity when none).
  private wrongFrom = Infinity;
  private readonly delay: number;
  private readonly maxRollback: number;
  private readonly checkEvery: number;
  private checkedTo = 0;
  private readonly hashes = new Map<number, string>();
  // Peers' hashes by frame, then by peer, until compared; and who was compared per frame
  // (peers repeat their latest check in every message).
  private readonly remoteChecks = new Map<number, Map<number, string>>();
  private readonly compared = new Map<number, Set<number>>();
  private lastCheck: { frame: number; hash: string } | undefined;
  readonly stats: RollbackStats = { rollbacks: 0, resimulated: 0, stalls: 0, checks: 0 };

  constructor(private readonly o: RollbackOptions<State, Event, Output, Input, Start>) {
    const { players, local } = o;
    if (!(Number.isInteger(players) && players >= 2 && players <= 8))
      throw new RangeError('players must be 2..8');
    if (!(Number.isInteger(local) && local >= 0 && local < players))
      throw new RangeError('local player index');
    if (!o.game.restore) throw new RangeError('rollback needs game.restore');
    this.delay = o.inputDelay ?? 2;
    this.maxRollback = o.maxRollback ?? 8;
    this.checkEvery = o.checkEvery ?? 30;
    if (!(Number.isInteger(this.delay) && this.delay >= 0 && this.delay <= 30))
      throw new RangeError('inputDelay must be 0..30');
    if (!(Number.isInteger(this.maxRollback) && this.maxRollback >= 1 && this.maxRollback <= 120))
      throw new RangeError('maxRollback must be 1..120');
    if (!(Number.isInteger(this.checkEvery) && this.checkEvery >= 0))
      throw new RangeError('checkEvery');
    this.known = Array.from({ length: players }, () => new Map());
    this.confirmed = new Array<number>(players).fill(0);
    this.latest = Array.from({ length: players }, () => ({
      frame: 0,
      input: structuredClone(o.idleInput),
    }));
    this.ackFrom = new Array<number>(players).fill(0);
    this.h = new GameHarness(o.game, o.output, o.start);
    o.game.present(this.h.state, [], o.output);
    this.snaps.set(0, this.h.snapshot({ tape: false }));
    // Our input for the first `delay` frames is idle.
    for (let f = 1; f <= this.delay; f++) this.learn(local, f, o.idleInput);
  }

  static async create<State, Event, Output, Input, Start = number>(
    o: RollbackOptions<State, Event, Output, Input, Start>,
  ): Promise<RollbackSession<State, Event, Output, Input, Start>> {
    await prepareGame(o.game, o.start);
    return new RollbackSession(o);
  }

  get harness(): GameHarness<State, Event, Output, Input[], Start> {
    return this.h;
  }
  get frame(): number {
    return this.h.frame;
  }
  // Every player's input is known up to this frame.
  get confirmedFrame(): number {
    return Math.min(...this.confirmed);
  }
  // Frames simulated on predictions that may still be undone.
  get predicted(): number {
    return Math.max(0, this.h.frame - this.confirmedFrame);
  }

  // Records player p's input for frame f; notes a misprediction for frames already run.
  private learn(p: number, f: number, input: Input): void {
    const known = this.known[p]!;
    if (f <= this.confirmed[p]! || known.has(f)) return;
    known.set(f, structuredClone(input));
    if (f <= this.h.frame) {
      const used = this.h.inputAt(f - 1)?.[p];
      if (stateHash(used) !== stateHash(input)) this.wrongFrom = Math.min(this.wrongFrom, f);
    }
    if (f > this.latest[p]!.frame) this.latest[p] = { frame: f, input: structuredClone(input) };
    let c = this.confirmed[p]!;
    while (known.has(c + 1)) c++;
    this.confirmed[p] = c;
  }

  // The inputs to use for frame f: known ones, else the newest known before f.
  private inputsFor(f: number): Input[] {
    return this.known.map((known, p) => {
      const k = known.get(f);
      if (k !== undefined) return structuredClone(k);
      // Inputs past `confirmed` may be known out of order; predict from the newest one
      // not after f.
      let best = this.latest[p]!.frame <= f ? this.latest[p]!.input : undefined;
      if (!best)
        for (let g = f - 1; g > this.confirmed[p]!; g--) {
          const x = known.get(g);
          if (x !== undefined) {
            best = x;
            break;
          }
        }
      if (!best) best = this.confirmed[p] ? known.get(this.confirmed[p])! : this.o.idleInput;
      return structuredClone(best);
    });
  }

  private step(): void {
    if (this.h.failure) this.h.rewindTo(this.snaps.get(this.h.frame)!);
    this.h.advance(this.inputsFor(this.h.frame + 1), () => {
      this.snaps.set(this.h.frame, this.h.snapshot({ tape: false }));
    });
  }

  // Runs one logic frame with this peer's input (used `inputDelay` frames later). Returns
  // false when it waits for a peer that is more than `maxRollback` frames behind; the
  // input is then dropped, so sample again next tick.
  tick(localInput: Input): boolean {
    this.resolve();
    const next = this.h.frame + 1;
    const behind = next - this.minRemoteConfirmed();
    if (behind > this.maxRollback) {
      this.stats.stalls++;
      this.flush();
      return false;
    }
    this.learn(this.o.local, next + this.delay, localInput);
    this.step();
    this.afterFrame();
    this.flush();
    return true;
  }

  // Takes a message from another peer. Call it as messages arrive (between ticks).
  receive(m: RollbackMessage<Input>): void {
    const { from } = m;
    if (!(Number.isInteger(from) && from >= 0 && from < this.o.players) || from === this.o.local)
      throw new RangeError(`message from player ${String(from)}`);
    if (!Number.isInteger(m.start) || m.start < 1) throw new RangeError('message start frame');
    m.inputs.forEach((input, i) => this.learn(from, m.start + i, input));
    this.ackFrom[from] = Math.max(this.ackFrom[from]!, m.acks[this.o.local] ?? 0);
    if (m.check) {
      const f = m.check.frame;
      if (!this.compared.get(f)?.has(from) && f >= this.checkedTo - 10 * (this.checkEvery || 1)) {
        if (!this.remoteChecks.has(f)) this.remoteChecks.set(f, new Map());
        this.remoteChecks.get(f)!.set(from, m.check.hash);
        this.compare(f);
      }
    }
  }

  // Applies corrections: back to the frame before the first wrong input, then forward.
  private resolve(): void {
    if (this.wrongFrom === Infinity) return;
    const back = this.wrongFrom - 1;
    this.wrongFrom = Infinity;
    const snap = this.snaps.get(back);
    if (!snap) throw new Error(`no snapshot for frame ${back} (rollback past maxRollback)`);
    const now = this.h.frame;
    this.h.rewindTo(snap);
    for (const f of this.snaps.keys()) if (f > back) this.snaps.delete(f);
    while (this.h.frame < now) this.step();
    this.stats.rollbacks++;
    this.stats.resimulated += now - back;
  }

  private minRemoteConfirmed(): number {
    let m = Infinity;
    for (let p = 0; p < this.o.players; p++)
      if (p !== this.o.local) m = Math.min(m, this.confirmed[p]!);
    return m;
  }

  // Hash checks on settled frames, then forget snapshots no rollback can need.
  private afterFrame(): void {
    const settled = Math.min(this.confirmedFrame, this.h.frame);
    if (this.wrongFrom === Infinity && this.checkEvery) {
      for (let f = this.checkedTo + 1; f <= settled; f++) {
        if (f % this.checkEvery) continue;
        const snap = this.snaps.get(f);
        if (!snap) continue;
        const hash = stateHash(snap.state);
        this.hashes.set(f, hash);
        this.lastCheck = { frame: f, hash };
        this.compare(f);
      }
      this.checkedTo = Math.max(this.checkedTo, settled);
      this.forgetChecks();
    }
    for (const f of this.snaps.keys()) if (f < settled) this.snaps.delete(f);
  }

  private compare(frame: number): void {
    const mine = this.hashes.get(frame),
      theirs = this.remoteChecks.get(frame);
    if (mine === undefined || !theirs) return;
    this.remoteChecks.delete(frame);
    if (!this.compared.has(frame)) this.compared.set(frame, new Set());
    for (const [from, hash] of theirs) {
      this.compared.get(frame)!.add(from);
      if (mine === hash) this.stats.checks++;
      else this.o.onDesync?.({ frame, local: mine, remote: hash, from });
    }
  }

  // Keeps hashes (ours and the peers') of recent check frames only.
  private forgetChecks(): void {
    const old = this.checkedTo - 10 * (this.checkEvery || 1);
    for (const f of this.hashes.keys()) if (f < old) this.hashes.delete(f);
    for (const f of this.remoteChecks.keys()) if (f < old) this.remoteChecks.delete(f);
    for (const f of this.compared.keys()) if (f < old) this.compared.delete(f);
  }

  // Sends our inputs that some peer has not acknowledged.
  private flush(): void {
    const local = this.o.local;
    let from = Infinity;
    for (let p = 0; p < this.o.players; p++)
      if (p !== local) from = Math.min(from, this.ackFrom[p]!);
    const known = this.known[local]!;
    const inputs: Input[] = [];
    for (let f = from + 1; known.has(f); f++) inputs.push(structuredClone(known.get(f)!));
    // No rollback goes back past the frame every input is known for, and the peers have
    // our inputs up to `from`: older inputs are no longer needed.
    const settled = this.confirmedFrame;
    for (let p = 0; p < this.o.players; p++) {
      const keepFrom = p === local ? Math.min(settled, from + 1) : settled;
      for (const f of this.known[p]!.keys()) if (f < keepFrom) this.known[p]!.delete(f);
    }
    this.o.send({
      from: local,
      start: from + 1,
      inputs,
      acks: [...this.confirmed],
      ...(this.lastCheck ? { check: { ...this.lastCheck } } : {}),
    });
  }
}

export { RollbackSession, RollbackOptions, RollbackMessage, RollbackStats };
