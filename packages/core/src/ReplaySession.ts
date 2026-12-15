// A live game session with replay tools, independent of any UI:
//
// - runs the game from the wall clock (RealtimeDriver) and records a state hash per frame;
// - snapshots the harness when a run starts (as the game's events say), so the last
//   finished run can be watched again (startReplay), at 1-8x speed (replaySpeed);
// - playTape() plays any tape from its start, e.g. one loaded from a file;
// - verify() re-simulates the whole session from its start and compares every frame's hash;
//   startVerify() does the same in slices, so a long session can be checked without
//   freezing the page (call job.step(ms) once per animation frame);
// - rewind(frames) goes back in the live run (option `rewind`), and saveState() /
//   loadState() keep a run to continue later.
//
// An exception in the game's `step` stops the live run (`harness.failure`) with its record
// intact: pump() passes the exception on once, then runs nothing until rewind() or
// loadState(). An exception during a replay ends the replay.
//
// The output shown to the player is `session.output`: the live one, or the replay's.
import {
  GameHarness,
  GameModule,
  HarnessSnapshot,
  InputTape,
  RealtimeDriver,
  prepareGame,
  replayHashes,
} from './GameHarness.js';
import { stateHash } from './StateHash.js';
import { HashLog } from './CompactLog.js';

type ReplaySessionOptions<State, Event, Output, Input, Start = number> = {
  game: GameModule<State, Event, Output, Input, Start>;
  // The live output, and a factory for fresh outputs used by replays.
  output: Output;
  createOutput: () => Output;
  // The run's start (`init`'s argument): a seed number or any plain data.
  seed: Start;
  frameMs: number;
  readInput: () => Input;
  // Input for a replay frame past the end of the tape (never used by a well-formed run).
  idleInput: Input;
  // Which frames start and end a run. Without these, nothing can be watched.
  isRunStart?: (events: readonly Event[]) => boolean;
  isRunEnd?: (events: readonly Event[]) => boolean;
  // Frames after the end of a run to include in its replay (e.g. a death animation).
  endTail?: number;
  // Rewind: keep a snapshot (without tape) every `every` live frames, at most `keep` of
  // them, so rewind() can go back up to about every * keep frames. Needs `game.restore`.
  rewind?: { every: number; keep: number };
  // Called after every live frame (also for frames re-simulated by rewind and loadState).
  onFrame?: (
    events: readonly Event[],
    harness: GameHarness<State, Event, Output, Input, Start>,
  ) => void;
  now?: () => number;
};

type VerifyResult<Start = number> = {
  frames: number;
  ms: number;
  divergence: number;
  finalHash: string | null;
  seed: Start;
};
// `compared` frames had a recorded hash to compare against (none for a loaded tape).
type ReplayResult = { frames: number; matched: number; compared: number; finalHash: string };
// An incremental verification. `step` runs for about `maxMs` and returns the result once
// finished (stopping early at the first divergence), otherwise null.
type VerifyJob<Start = number> = {
  readonly frames: number;
  readonly checked: number;
  step(maxMs: number): VerifyResult<Start> | null;
};

// A run starts from a snapshot (games with `restore`) or from a frame reached by
// re-simulating the live tape (games without it).
// `ended` is the frame whose events ended the run (0 while it runs); `end` adds the tail.
type Run<Input, Start> = {
  start: HarnessSnapshot<Input, Start> | number;
  ended: number;
  end: number;
};
const runStartFrame = <Input, Start>(r: Run<Input, Start>) =>
  typeof r.start === 'number' ? r.start : r.start.frame;
type ActiveReplay<State, Event, Output, Input, Start> = {
  harness: GameHarness<State, Event, Output, Input, Start>;
  output: Output;
  driver: RealtimeDriver<State, Event, Output, Input, Start>;
  // Input for 0-based frame index, and the recorded hash after it (if any).
  input: (index: number) => Input | undefined;
  expected: (index: number) => string | undefined;
  startFrame: number;
  end: number;
  matched: number;
  compared: number;
  done: boolean;
};

class ReplaySession<State, Event, Output, Input, Start = number> {
  private live: GameHarness<State, Event, Output, Input, Start>;
  private hashes = new HashLog();
  // Rewind points (snapshots without tape), oldest first.
  private points: HarnessSnapshot<Input, Start>[] = [];
  // Frames the live history was cut back to (by rewind or loadState), in order; verify
  // jobs use it to stop before frames that no longer exist.
  private readonly cuts: number[] = [];
  private readonly driver: RealtimeDriver<State, Event, Output, Input, Start>;
  private current: Run<Input, Start> | null = null;
  private lastRun: Run<Input, Start> | null = null;
  private active: ActiveReplay<State, Event, Output, Input, Start> | null = null;
  private speed = 1;
  // Called when a replay finishes or is stopped.
  onReplayEnd: (result: ReplayResult) => void = () => {};

  // A game with `prepare` must be prepared for `seed` first; ReplaySession.create does both.
  constructor(private readonly o: ReplaySessionOptions<State, Event, Output, Input, Start>) {
    if (o.rewind) {
      const { every, keep } = o.rewind;
      if (!(Number.isInteger(every) && every >= 1 && Number.isInteger(keep) && keep >= 1))
        throw new RangeError('rewind every and keep must be positive integers');
      if (!o.game.restore) throw new RangeError('rewind needs game.restore');
    }
    this.live = new GameHarness(o.game, o.output, o.seed);
    o.game.present(this.live.state, [], o.output);
    if (o.rewind) this.points.push(this.live.snapshot({ tape: false }));
    this.driver = new RealtimeDriver(this.live, o.frameMs, o.readInput, (events, h) =>
      this.record(events, h),
    );
  }

  // Bookkeeping after every live frame.
  private record(
    events: readonly Event[],
    h: GameHarness<State, Event, Output, Input, Start>,
  ): void {
    const o = this.o;
    this.hashes.push(h.hash());
    // Without the tape: the replay reads inputs from the live harness. A game without
    // `restore` keeps only the frame, and the replay re-simulates up to it.
    if (o.isRunStart?.(events))
      this.current = {
        start: o.game.restore ? h.snapshot({ tape: false }) : h.frame,
        ended: 0,
        end: 0,
      };
    if (o.isRunEnd?.(events) && this.current) {
      this.current.ended = h.frame;
      this.current.end = h.frame + (o.endTail ?? 0);
      this.lastRun = this.current;
      this.current = null;
    }
    if (o.rewind && h.frame % o.rewind.every === 0) {
      this.points.push(h.snapshot({ tape: false }));
      if (this.points.length > o.rewind.keep) this.points.shift();
    }
    o.onFrame?.(events, h);
  }

  // The live run's harness. loadState() replaces it, so read it again after a load.
  get harness(): GameHarness<State, Event, Output, Input, Start> {
    return this.live;
  }

  // ---- rewind and saved states ----

  // How many frames rewind() can go back right now (0 without the `rewind` option).
  get rewindable(): number {
    const oldest = this.points[0];
    return oldest ? this.live.frame - oldest.frame : 0;
  }

  // Goes back up to `frames` frames of the live run (no further than the oldest kept rewind
  // point) and returns how many frames it went back. Play then continues from there and
  // records a new branch: the tape, the hashes and the watchable run lose the frames after
  // it. The frames between the rewind point and the target are re-simulated with their
  // recorded input and presented. Returns 0 while a replay runs.
  rewind(frames: number): number {
    if (!this.o.rewind) throw new RangeError('rewind is not enabled (option rewind)');
    if (!(Number.isInteger(frames) && frames >= 0)) throw new RangeError('rewind frames');
    if (this.active || !frames) return 0;
    const now = this.live.frame;
    const target = Math.max(this.points[0]!.frame, now - frames);
    let i = this.points.length - 1;
    while (i > 0 && this.points[i]!.frame > target) i--;
    const point = this.points[i]!;
    const inputs: Input[] = [];
    for (let f = point.frame; f < target; f++) inputs.push(this.live.inputAt(f)!);
    this.live.rewindTo(point);
    this.hashes.truncate(point.frame);
    this.points.length = i + 1;
    this.dropRunsAfter(point.frame);
    try {
      for (const input of inputs)
        this.live.advance(input, (events) => this.record(events, this.live));
    } finally {
      // Frames up to here are re-recorded unchanged: the target, unless the game threw.
      this.cuts.push(this.live.frame);
      this.driver.attach(this.live); // timing restarts: no burst of catch-up frames
    }
    return now - target;
  }

  // Forgets runs that reach past `frame`. A run that started at or before it and ended
  // after it is in progress again.
  private dropRunsAfter(frame: number): void {
    if (this.current && runStartFrame(this.current) > frame) this.current = null;
    const last = this.lastRun;
    if (last && last.ended > frame) {
      this.lastRun = null;
      if (runStartFrame(last) <= frame) this.current = { start: last.start, ended: 0, end: 0 };
    }
  }

  // The live run as a harness snapshot with its whole tape: plain data to keep (as JSON)
  // and continue later with loadState().
  saveState(): HarnessSnapshot<Input, Start> {
    return this.live.snapshot();
  }

  // Continues from a saved state of this game (from saveState(), possibly of another
  // session), replacing the live run. Its tape is re-simulated to rebuild the per-frame
  // hashes, and must reach the saved state, so a tampered or mismatched save is refused.
  // That takes about as long as verify(). The game must be prepared for the save's start.
  // Returns false while a replay runs.
  loadState(s: HarnessSnapshot<Input, Start>): boolean {
    if (this.active) return false;
    if (s.tapeStart) throw new RangeError('a saved state needs its whole tape');
    const { game, output } = this.o;
    const h = GameHarness.restore(game, output, s);
    const hashes = replayHashes(game, { seed: h.seed, inputs: s.inputs });
    if (hashes.length && hashes[hashes.length - 1] !== h.hash())
      throw new Error('the saved state does not match its tape');
    if (s.output === undefined) game.present(h.state, [], output);
    this.live = h;
    this.hashes = new HashLog();
    for (const x of hashes) this.hashes.push(x);
    this.points = this.o.rewind ? [h.snapshot({ tape: false })] : [];
    this.current = this.lastRun = null;
    this.cuts.push(0);
    this.driver.attach(h);
    return true;
  }

  static async create<State, Event, Output, Input, Start = number>(
    options: ReplaySessionOptions<State, Event, Output, Input, Start>,
  ): Promise<ReplaySession<State, Event, Output, Input, Start>> {
    await prepareGame(options.game, options.seed);
    return new ReplaySession(options);
  }

  // The live state hash after frame `index + 1`, and how many are recorded (one per frame).
  hashAt(index: number): string | undefined {
    return this.hashes.at(index);
  }
  get hashCount(): number {
    return this.hashes.length;
  }
  get lastHash(): string | undefined {
    return this.hashes.at(this.hashes.length - 1);
  }
  // Approximate bytes used by the session's records (tape and hashes).
  get recordBytes(): number {
    return this.live.tapeBytes + this.hashes.byteLength;
  }

  get seed(): Start {
    return this.live.seed;
  }
  get output(): Output {
    return this.active ? this.active.output : this.o.output;
  }
  // The harness whose output is shown: the replay's while one runs, otherwise the live one.
  get activeHarness(): GameHarness<State, Event, Output, Input, Start> {
    return this.active ? this.active.harness : this.harness;
  }
  get replaying(): { frame: number; hash: string } | null {
    return this.active
      ? { frame: this.active.harness.frame, hash: this.active.harness.hash() }
      : null;
  }
  // A finished run is available, its tail has been recorded, and no replay is running.
  get canWatch(): boolean {
    return !this.active && !!this.lastRun && this.lastRun.end <= this.live.frame;
  }

  // Advances whichever harness is active. Returns the number of frames run.
  pump(now: number): number {
    const a = this.active;
    if (!a) return this.driver.pump(now);
    try {
      return a.driver.pump(now);
    } catch (error) {
      a.done = true;
      throw error;
    } finally {
      if (a.done) this.stopReplay();
    }
  }

  verify(): VerifyResult<Start> {
    return this.startVerify().step(Infinity)!;
  }

  // Verifies the frames recorded so far; frames played after this call are not included.
  startVerify(): VerifyJob<Start> {
    const { game } = this.o;
    const seed = this.live.seed;
    const live = this.live;
    const firstCut = this.cuts.length;
    const now = this.o.now ?? (() => globalThis.performance?.now() ?? Date.now());
    let frames = live.frame;
    const state = game.init(structuredClone(seed));
    let checked = 0,
      ms = 0,
      divergence = 0,
      last: string | null = null,
      result: VerifyResult<Start> | null = null;
    return {
      frames,
      get checked() {
        return checked;
      },
      step: (maxMs) => {
        if (result) return result;
        const t0 = now();
        // Rewinding or loading after this job started cuts the frames it may check.
        if (live !== this.live) frames = checked;
        for (let i = firstCut; i < this.cuts.length; i++) frames = Math.min(frames, this.cuts[i]!);
        if (checked > frames) {
          checked = frames;
          last = null;
        }
        while (checked < frames && !divergence) {
          game.step(state, live.inputAt(checked)!);
          last = stateHash(game.snapshot(state));
          checked++;
          if (last !== this.hashes.at(checked - 1)) divergence = checked;
          if (checked % 64 === 0 && now() - t0 >= maxMs) break;
        }
        ms += now() - t0;
        if (checked < frames && !divergence) return null;
        result = { frames: checked, ms, divergence, finalHash: last, seed };
        return result;
      },
    };
  }

  // Replay speed multiplier (1-8); applies to the running replay and later ones.
  get replaySpeed(): number {
    return this.speed;
  }
  set replaySpeed(speed: number) {
    if (!(speed >= 1 && speed <= 8)) throw new RangeError('replay speed 1-8');
    this.speed = speed;
    if (this.active) this.active.driver = this.replayDriver(this.active);
  }

  private replayDriver(a: ActiveReplay<State, Event, Output, Input, Start>) {
    return new RealtimeDriver(
      a.harness,
      this.o.frameMs / this.speed,
      () => (a.done ? this.o.idleInput : (a.input(a.harness.frame) ?? this.o.idleInput)),
      (_, h) => {
        if (a.done) return;
        const want = a.expected(h.frame - 1);
        if (want !== undefined) {
          a.compared++;
          if (h.hash() === want) a.matched++;
        }
        if (h.frame >= a.end) a.done = true;
      },
    );
  }

  private begin(
    harness: GameHarness<State, Event, Output, Input, Start>,
    output: Output,
    end: number,
    input: (index: number) => Input | undefined,
    expected: (index: number) => string | undefined,
  ) {
    const a = {
      harness,
      output,
      input,
      expected,
      startFrame: harness.frame,
      end,
      matched: 0,
      compared: 0,
      done: false,
    } as ActiveReplay<State, Event, Output, Input, Start>;
    a.driver = this.replayDriver(a);
    this.active = a;
  }

  // Starts watching the last finished run. Returns false if there is none to watch.
  startReplay(): boolean {
    const run = this.lastRun;
    if (!run || !this.canWatch) return false;
    const output = this.o.createOutput();
    const harness =
      typeof run.start === 'number'
        ? GameHarness.replay(this.o.game, output, this.live.seed, run.start, (i) =>
            this.live.inputAt(i),
          )
        : GameHarness.restore(this.o.game, output, structuredClone(run.start));
    this.begin(
      harness,
      output,
      run.end,
      (i) => this.live.inputAt(i),
      (i) => this.hashes.at(i),
    );
    return true;
  }

  // Plays a whole tape (e.g. one loaded from a file) from its start in a fresh output. With
  // `hashes`, every frame is compared with them. Returns false while a replay is running.
  // A game with `prepare` must be prepared for the tape's start (await prepareGame).
  playTape(tape: InputTape<Input, Start>, hashes?: readonly string[]): boolean {
    if (this.active) return false;
    const output = this.o.createOutput();
    const harness = new GameHarness(this.o.game, output, tape.seed);
    this.o.game.present(harness.state, [], output);
    const inputs = structuredClone(tape.inputs);
    this.begin(
      harness,
      output,
      inputs.length,
      (i) => inputs[i],
      (i) => hashes?.[i],
    );
    return true;
  }

  stopReplay(): ReplayResult | null {
    const a = this.active;
    if (!a) return null;
    this.active = null;
    this.driver.attach(this.live); // live timing restarts: no burst of catch-up frames
    const result = {
      frames: Math.min(a.harness.frame, a.end) - a.startFrame,
      matched: a.matched,
      compared: a.compared,
      finalHash: a.harness.hash(),
    };
    this.onReplayEnd(result);
    return result;
  }
}

export { ReplaySession, ReplaySessionOptions, VerifyResult, VerifyJob, ReplayResult };
