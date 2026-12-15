// Runs a game written as a pure step function and records it for replay.
//
// A game implements GameModule:
//   prepare(start)?         → optional, async: load what the run needs (assets, decoded
//                             graphics) before init. Not part of the state. Called once per
//                             distinct start through prepareGame / GameHarness.create.
//   init(start)             → initial state. `start` is the run's identity: a seed number
//                             by default, or any plain data (content, difficulty, seeds...).
//   step(state, input)      → events; advances one logic frame. Must depend only on
//                             state and input (no clocks, no Math.random, no I/O).
//   present(state, events, output)
//                           → writes to the output devices (virtual video/audio).
//                             Must not change state.
//   snapshot(state)         → plain data: what is hashed every frame. It may share objects
//                             with the state: the harness copies what it keeps.
//   restore(data)?          → optional inverse of snapshot. Without it, restoring a
//                             snapshot re-simulates its tape from the start (slower, and it
//                             needs the whole tape), so games whose state is not yet fully
//                             serializable still get replay and verification.
//
// The harness owns the frame counter and the input tape. Replaying a tape from the
// same start must give the same state hash on every frame; `replayHashes` and
// `firstDivergence` check that.
//
// Input is a held-button mask (number) by default. Games that need taps shorter than a
// frame, change order or host commands use FrameInput (see FrameInput.ts and
// InputMapper.sampleFrame), or their own type. Any input and start must be plain data, as
// they are stored in tapes.
//
// An exception in `step` stops the run: the state may be half changed, and playing on from
// it could not be replayed. `failure` says what happened, the tape ends at the last whole
// frame, and the run continues once rewindTo (or a saved state) gives it a sound state. An
// exception in `present` is passed on too, but the frame counts: the state is complete.
//
// The tape and snapshot field holding the start is still called `seed`, as in earlier
// versions; for games with a number start nothing changes.
import { snapshotVersion } from './SnapshotVersion.js';
import { SnapshottableOutput } from './Output.js';
import { FixedFrameClock } from './FixedFrameClock.js';
import { InputLog } from './CompactLog.js';
import { stateHash, canonicalString } from './StateHash.js';
import { validateFrameInput, FrameInput } from './FrameInput.js';

interface GameModule<State, Event, Output, Input = number, Start = number> {
  prepare?(start: Start): Promise<void>;
  init(start: Start): State;
  step(state: State, input: Input): readonly Event[];
  present(state: State, events: readonly Event[], output: Output): void;
  snapshot(state: State): unknown;
  restore?(data: unknown): State;
}

type InputTape<Input = number, Start = number> = { seed: Start; inputs: Input[] };
// Version 1 (0.10.0): `version` added. Snapshots without it (version 0) read the same way.
const HARNESS_SNAPSHOT_VERSION = 1;

type HarnessSnapshot<Input = number, Start = number> = {
  version?: number;
  seed: Start;
  frame: number;
  state: unknown;
  // Inputs for frames tapeStart+1 .. frame. A snapshot taken with { tape: false } has none:
  // tapeStart equals frame (and the restored harness has no tape before it).
  inputs: Input[];
  tapeStart?: number;
  // Present when the output can snapshot itself (e.g. NesConsole). Needed when `present`
  // writes only changes, such as a nametable drawn once on room entry.
  output?: unknown;
};
// The `step` call that threw: the frame it was computing, its input and the exception.
type StepFailure<Input = number> = { frame: number; input: Input; error: unknown };

function isSnapshottable(o: unknown): o is SnapshottableOutput {
  return (
    typeof o === 'object' &&
    o !== null &&
    typeof (o as SnapshottableOutput).snapshot === 'function' &&
    typeof (o as SnapshottableOutput).restore === 'function'
  );
}

// Numbers must be non-negative integer masks; FrameInput is validated; anything else must
// be plain data (StateHash rejects functions, class instances and cycles).
function checkInput(input: unknown): void {
  if (typeof input === 'number') {
    if (!Number.isInteger(input) || input < 0) throw new RangeError('input mask');
  } else if (typeof input === 'object' && input !== null && 'held' in input)
    validateFrameInput(input as FrameInput);
  else canonicalString(input);
}

// ---- prepare ----
// Per game module: the starts already prepared (by canonical form), and those in progress.
const preparation = new WeakMap<object, Map<string, Promise<void> | true>>();

// Runs `game.prepare(start)` once per distinct start; concurrent calls share one run. A
// failed preparation is forgotten, so it can be retried.
async function prepareGame<Start>(
  game: { prepare?(start: Start): Promise<void> },
  start: Start,
): Promise<void> {
  if (!game.prepare) return;
  const key = canonicalString(start);
  let done = preparation.get(game);
  if (!done) preparation.set(game, (done = new Map()));
  const state = done.get(key);
  if (state === true) return;
  if (state) return state;
  const run = game.prepare(structuredClone(start)).then(
    () => void done.set(key, true),
    (error: unknown) => {
      done.delete(key);
      throw error;
    },
  );
  done.set(key, run);
  return run;
}

function isPrepared<Start>(game: { prepare?(start: Start): Promise<void> }, start: Start): boolean {
  return !game.prepare || preparation.get(game)?.get(canonicalString(start)) === true;
}

function requirePrepared<Start>(game: { prepare?(start: Start): Promise<void> }, start: Start) {
  if (!isPrepared(game, start))
    throw new Error('game.prepare(start) has not finished: await prepareGame(game, start) first');
}

class GameHarness<State, Event, Output, Input = number, Start = number> {
  private current: State;
  private frameCount = 0;
  private readonly inputs = new InputLog<Input>();
  // Frame where the recorded inputs begin (0 unless restored from a snapshot without tape).
  private tapeStart = 0;
  private failed: StepFailure<Input> | null = null;
  private readonly start: Start;

  // `start` defaults to seed 0. A game with `prepare` must be prepared for this start first
  // (GameHarness.create does both).
  constructor(
    private readonly game: GameModule<State, Event, Output, Input, Start>,
    private readonly output: Output,
    start: Start = 0 as Start,
  ) {
    canonicalString(start); // plain data only: it is stored in tapes and snapshots
    requirePrepared(game, start);
    this.start = structuredClone(start);
    this.current = game.init(structuredClone(start));
  }

  // Prepares the game for `start` (if it has `prepare`), then creates the harness.
  static async create<State, Event, Output, Input = number, Start = number>(
    game: GameModule<State, Event, Output, Input, Start>,
    output: Output,
    start: Start = 0 as Start,
  ): Promise<GameHarness<State, Event, Output, Input, Start>> {
    await prepareGame(game, start);
    return new GameHarness(game, output, start);
  }

  // The run's start (a copy). Named `seed` for compatibility; it is any plain data.
  get seed(): Start {
    return structuredClone(this.start);
  }
  get frame() {
    return this.frameCount;
  }
  get state(): State {
    return this.current;
  }
  // Set when `step` threw: the run is stopped until rewindTo. Null while it is sound.
  get failure(): StepFailure<Input> | null {
    return this.failed;
  }
  private requireSound(): void {
    if (this.failed)
      throw new Error(`step failed at frame ${this.failed.frame}: rewind or load a state first`);
  }
  // The whole input tape from the start. Throws for a harness restored without its tape.
  get tape(): InputTape<Input, Start> {
    if (this.tapeStart) throw new RangeError(`no tape before frame ${this.tapeStart}`);
    return { seed: this.seed, inputs: this.inputs.toArray() };
  }

  // The recorded input for frame `index + 1` (a copy), without copying the whole tape.
  inputAt(index: number): Input | undefined {
    return this.inputs.at(index - this.tapeStart);
  }

  // Approximate bytes used by the recorded tape.
  get tapeBytes(): number {
    return this.inputs.byteLength;
  }

  // Runs one frame. `onStepped` is called once the frame has been presented, also when
  // `present` throws, so a caller can record every frame the tape holds.
  advance(input: Input, onStepped?: (events: readonly Event[]) => void): readonly Event[] {
    this.requireSound();
    checkInput(input);
    // The tape keeps its own copy (InputLog copies or packs it), so later mutation by the
    // caller or by `step` cannot change it.
    this.inputs.push(input);
    const events = this.stepOrFail(input);
    this.frameCount++;
    try {
      this.game.present(this.current, events, this.output);
    } finally {
      onStepped?.(events);
    }
    return events;
  }

  // `step` with the input just recorded; if it throws, the input leaves the tape again.
  private stepOrFail(input: Input): readonly Event[] {
    try {
      return this.game.step(this.current, input);
    } catch (error) {
      const last = this.inputs.length - 1;
      this.failed = { frame: this.frameCount + 1, input: this.inputs.at(last)!, error };
      this.inputs.truncate(last);
      throw error;
    }
  }

  hash(): string {
    return stateHash(this.game.snapshot(this.current));
  }

  // With { tape: false } the snapshot leaves out the recorded inputs, which makes it small
  // and fast to take late in a long session; the restored harness then has no tape before
  // the snapshot's frame. Needs `game.restore`: without it, a snapshot is restored by
  // re-simulating its tape, so the tape must be in it.
  snapshot(options: { tape?: boolean } = {}): HarnessSnapshot<Input, Start> {
    this.requireSound();
    const withTape = options.tape ?? true;
    if (withTape && this.tapeStart) throw new RangeError(`no tape before frame ${this.tapeStart}`);
    if (!withTape && !this.game.restore)
      throw new RangeError('a snapshot without tape needs game.restore');
    return {
      version: HARNESS_SNAPSHOT_VERSION,
      seed: this.seed,
      frame: this.frameCount,
      state: structuredClone(this.game.snapshot(this.current)),
      inputs: withTape ? this.inputs.toArray() : [],
      ...(withTape ? {} : { tapeStart: this.frameCount }),
      ...(isSnapshottable(this.output) ? { output: this.output.snapshot() } : {}),
    };
  }

  // Goes back to an earlier frame of this run, in place: the state (and the output, if the
  // snapshot holds it) becomes the snapshot's, and the tape drops every input after its
  // frame, so later play records a new branch. `s` must come from this harness (or one it
  // was restored from) at a frame not past the current one; a snapshot without tape is
  // enough. Needs `game.restore`. A run stopped by a failed step can go on after it.
  rewindTo(s: HarnessSnapshot<Input, Start>): void {
    snapshotVersion(s, HARNESS_SNAPSHOT_VERSION, 'harness');
    if (!this.game.restore) throw new RangeError('rewinding needs game.restore');
    if (canonicalString(s.seed) !== canonicalString(this.start))
      throw new RangeError('snapshot is from another run');
    if (!(Number.isInteger(s.frame) && s.frame >= this.tapeStart && s.frame <= this.frameCount))
      throw new RangeError(`cannot rewind to frame ${s.frame}`);
    this.current = this.game.restore(structuredClone(s.state));
    this.failed = null;
    this.inputs.truncate(s.frame - this.tapeStart);
    this.frameCount = s.frame;
    if (s.output !== undefined && isSnapshottable(this.output))
      this.output.restore(structuredClone(s.output));
  }

  // With `game.restore`, the state is restored directly. Without it, the snapshot's tape is
  // re-simulated from its start (presenting every frame to `output`), and the result must
  // hash the same as the snapshot's state.
  static restore<State, Event, Output, Input = number, Start = number>(
    game: GameModule<State, Event, Output, Input, Start>,
    output: Output,
    s: HarnessSnapshot<Input, Start>,
  ): GameHarness<State, Event, Output, Input, Start> {
    snapshotVersion(s, HARNESS_SNAPSHOT_VERSION, 'harness');
    const tapeStart = s.tapeStart ?? 0;
    if (!(Number.isInteger(tapeStart) && tapeStart >= 0) || tapeStart + s.inputs.length !== s.frame)
      throw new RangeError('snapshot tape length');
    if (!game.restore) {
      if (tapeStart) throw new RangeError('a snapshot without tape needs game.restore');
      const h = GameHarness.replay(game, output, s.seed, s.frame, (i) => s.inputs[i]);
      if (h.hash() !== stateHash(s.state))
        throw new Error('re-simulating the snapshot tape did not reach the snapshot state');
      if (s.output !== undefined && isSnapshottable(output))
        output.restore(structuredClone(s.output));
      return h;
    }
    const h = new GameHarness(game, output, s.seed);
    h.current = game.restore(structuredClone(s.state));
    h.frameCount = s.frame;
    h.tapeStart = tapeStart;
    for (const input of s.inputs) h.inputs.push(input);
    if (s.output !== undefined && isSnapshottable(output))
      output.restore(structuredClone(s.output));
    return h;
  }

  // A harness at frame `frames` of a run, built by re-simulating from `start` with the
  // inputs `inputAt(0..frames-1)` (each presented, so `output` ends up as live play leaves
  // it). This is how games without `restore` reach a frame.
  static replay<State, Event, Output, Input = number, Start = number>(
    game: GameModule<State, Event, Output, Input, Start>,
    output: Output,
    start: Start,
    frames: number,
    inputAt: (index: number) => Input | undefined,
  ): GameHarness<State, Event, Output, Input, Start> {
    const h = new GameHarness(game, output, start);
    game.present(h.current, [], output);
    for (let i = 0; i < frames; i++) {
      const input = inputAt(i);
      if (input === undefined) throw new RangeError(`no input for frame ${i + 1}`);
      h.advance(input);
    }
    return h;
  }
}

// Runs a tape from its start without presenting and returns the state hash after each frame.
function replayHashes<State, Event, Output, Input = number, Start = number>(
  game: GameModule<State, Event, Output, Input, Start>,
  tape: InputTape<Input, Start>,
): string[] {
  requirePrepared(game, tape.seed);
  const state = game.init(structuredClone(tape.seed));
  return tape.inputs.map((input) => {
    game.step(state, input);
    return stateHash(game.snapshot(state));
  });
}

// First frame (1-based) where a replay differs from expected hashes, or 0 if identical.
function firstDivergence(expected: readonly string[], actual: readonly string[]): number {
  const n = Math.max(expected.length, actual.length);
  for (let i = 0; i < n; i++) if (expected[i] !== actual[i]) return i + 1;
  return 0;
}

// Called after each logic frame with that frame's events (e.g. to record state hashes).
type FrameCallback<State, Event, Output, Input, Start = number> = (
  events: readonly Event[],
  harness: GameHarness<State, Event, Output, Input, Start>,
) => void;

// Drives a harness from wall-clock time (requestAnimationFrame timestamps).
class RealtimeDriver<State, Event, Output, Input = number, Start = number> {
  private clock: FixedFrameClock;
  constructor(
    private harness: GameHarness<State, Event, Output, Input, Start>,
    private readonly frameMs: number,
    private readonly readInput: () => Input,
    private readonly onFrame?: FrameCallback<State, Event, Output, Input, Start>,
  ) {
    this.clock = new FixedFrameClock(frameMs, true);
  }
  get current(): GameHarness<State, Event, Output, Input, Start> {
    return this.harness;
  }
  // Returns how many logic frames ran: none after a failed step (see GameHarness.failure),
  // whose exception was passed on by the pump it happened in.
  pump(now: number): number {
    let n = 0;
    this.clock.advance(now, () => {
      if (this.harness.failure) return;
      this.harness.advance(this.readInput(), (events) => this.onFrame?.(events, this.harness));
      n++;
    });
    return n;
  }
  // Switches to another harness (e.g. a restored one) and restarts timing, so the
  // time spent elsewhere is not replayed as a burst of frames.
  attach(harness: GameHarness<State, Event, Output, Input, Start>): void {
    this.harness = harness;
    this.clock = new FixedFrameClock(this.frameMs, true);
  }
}

export {
  HARNESS_SNAPSHOT_VERSION,
  FrameCallback,
  GameModule,
  InputTape,
  HarnessSnapshot,
  StepFailure,
  GameHarness,
  replayHashes,
  firstDivergence,
  prepareGame,
  isPrepared,
  RealtimeDriver,
};
