// A live game session with replay tools, independent of any UI:
//
// - runs the game from the wall clock (RealtimeDriver) and records a state hash per frame;
// - snapshots the harness when a run starts (as the game's events say), so the last
//   finished run can be watched again (startReplay), at 1-8x speed (replaySpeed);
// - playTape() plays any tape from its start, e.g. one loaded from a file;
// - verify() re-simulates the whole session from its start and compares every frame's hash;
//   startVerify() does the same in slices, so a long session can be checked without
//   freezing the page (call job.step(ms) once per animation frame).
//
// The output shown to the player is `session.output`: the live one, or the replay's.
import {
  GameHarness,
  GameModule,
  HarnessSnapshot,
  InputTape,
  RealtimeDriver,
  prepareGame,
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
  // Called after every live frame.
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
type Run<Input, Start> = { start: HarnessSnapshot<Input, Start> | number; end: number };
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
  readonly harness: GameHarness<State, Event, Output, Input, Start>;
  private readonly hashes = new HashLog();
  private readonly driver: RealtimeDriver<State, Event, Output, Input, Start>;
  private current: Run<Input, Start> | null = null;
  private lastRun: Run<Input, Start> | null = null;
  private active: ActiveReplay<State, Event, Output, Input, Start> | null = null;
  private speed = 1;
  // Called when a replay finishes or is stopped.
  onReplayEnd: (result: ReplayResult) => void = () => {};

  // A game with `prepare` must be prepared for `seed` first; ReplaySession.create does both.
  constructor(private readonly o: ReplaySessionOptions<State, Event, Output, Input, Start>) {
    this.harness = new GameHarness(o.game, o.output, o.seed);
    o.game.present(this.harness.state, [], o.output);
    this.driver = new RealtimeDriver(this.harness, o.frameMs, o.readInput, (events, h) => {
      this.hashes.push(h.hash());
      // Without the tape: the replay reads inputs from the live harness. A game without
      // `restore` keeps only the frame, and the replay re-simulates up to it.
      if (o.isRunStart?.(events))
        this.current = { start: o.game.restore ? h.snapshot({ tape: false }) : h.frame, end: 0 };
      if (o.isRunEnd?.(events) && this.current) {
        this.current.end = h.frame + (o.endTail ?? 0);
        this.lastRun = this.current;
        this.current = null;
      }
      o.onFrame?.(events, h);
    });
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
    return this.harness.tapeBytes + this.hashes.byteLength;
  }

  get seed(): Start {
    return this.harness.seed;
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
    return !this.active && !!this.lastRun && this.lastRun.end <= this.harness.frame;
  }

  // Advances whichever harness is active. Returns the number of frames run.
  pump(now: number): number {
    const a = this.active;
    if (!a) return this.driver.pump(now);
    const n = a.driver.pump(now);
    if (a.done) this.stopReplay();
    return n;
  }

  verify(): VerifyResult<Start> {
    return this.startVerify().step(Infinity)!;
  }

  // Verifies the frames recorded so far; frames played after this call are not included.
  startVerify(): VerifyJob<Start> {
    const { game } = this.o;
    const seed = this.harness.seed;
    const now = this.o.now ?? (() => globalThis.performance?.now() ?? Date.now());
    const frames = this.harness.frame;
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
        while (checked < frames && !divergence) {
          game.step(state, this.harness.inputAt(checked)!);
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
        ? GameHarness.replay(this.o.game, output, this.harness.seed, run.start, (i) =>
            this.harness.inputAt(i),
          )
        : GameHarness.restore(this.o.game, output, structuredClone(run.start));
    this.begin(
      harness,
      output,
      run.end,
      (i) => this.harness.inputAt(i),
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
    this.driver.attach(this.harness); // live timing restarts: no burst of catch-up frames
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
