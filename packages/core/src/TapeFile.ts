// Versioned, compact input tapes for storage and exchange.
//
// Version 2 (written by encodeTape for FrameInput tapes with a number seed) holds FrameInput
// frames, run-length encoded:
//   { format: 'retro-engine-tape', version: 2, seed, frames: [...] }
// where each entry of `frames` is either
//   [count, held]                       `count` consecutive frames of just { held }
//   { h: held, e?: [button, down, ...], c?: [command, ...] }   one frame with changes
// `down` is 1 or 0. A typical tape shrinks to a few percent of its JSON size.
//
// Version 4 is version 2 plus analog axes, written only when some frame has a non-zero axis
// (so button-only tapes stay version 2 and older readers keep reading them):
//   [count, held]                       `count` frames of { held } with every axis centered
//   [count, held, [axis, ...]]          `count` frames of { held, axes }
//   { h, e?, c?, a?: [axis, ...] }      one frame with changes
// An empty `axes` array means the same as none and is not kept.
//
// Version 3 (written for any other tape: a game's own input type, FrameInput with fields of
// the game's own, or a start that is not a number) holds any plain-data inputs and start,
// run-length encoded by equality:
//   { format: 'retro-engine-tape', version: 3, seed: <plain data>, frames: [[count, input], ...] }
// Equal means the same canonical form (StateHash), so key order does not matter.
//
// decodeTape also reads the older shapes, so stored tapes keep replaying:
//   version 1: { seed, inputs: number[] }        held masks (GameHarness number tapes);
//                                                edges are derived by framesFromHeldMasks
//   raw:       { seed, inputs: FrameInput[] }    a GameHarness FrameInput tape as JSON
//
// Tapes may come from files a user opens, so decoding validates every frame and refuses
// tapes longer than `maxFrames` (default DEFAULT_MAX_TAPE_FRAMES, about 46 hours at 60 Hz)
// before allocating them. By default inputs must be FrameInput and the seed an integer;
// a game with its own types passes `input` and `start` validators.
import { FrameInput, framesFromHeldMasks, validateFrameInput } from './FrameInput.js';
import { InputTape } from './GameHarness.js';
import { canonicalString } from './StateHash.js';

// The format id keeps the engine's first name: it identifies a file format, and every tape
// recorded so far carries it. Renaming the engine does not change the format.
const TAPE_FORMAT = 'retro-engine-tape';
const TAPE_VERSION = 2;
const GENERIC_TAPE_VERSION = 3;
const AXIS_TAPE_VERSION = 4;
const DEFAULT_MAX_TAPE_FRAMES = 10_000_000;
type DecodeTapeOptions<Input = FrameInput, Start = number> = {
  maxFrames?: number;
  // Check and convert one decoded input / the start; throw RangeError to refuse the tape.
  // Defaults: FrameInput (validateFrameInput) and an integer seed.
  input?: (value: unknown) => Input;
  start?: (value: unknown) => Start;
};

type EncodedFrame =
  | [number, number]
  | [number, number, number[]]
  | { h: number; e?: number[]; c?: string[]; a?: number[] };
type TapeFileV2 = {
  format: typeof TAPE_FORMAT;
  version: 2 | 4;
  seed: number;
  frames: EncodedFrame[];
};
type TapeFileV3<Input = unknown, Start = unknown> = {
  format: typeof TAPE_FORMAT;
  version: 3;
  seed: Start;
  frames: [number, Input][];
};

const isPlain = (f: FrameInput) => !f.edges?.length && !f.commands?.length; // axes may vary

// No fields but the known ones (undefined counts as absent): versions 2 and 4 store only
// those, so an input with more needs version 3.
const hasOnly = (o: object, known: readonly string[]) =>
  Object.entries(o).every(([key, value]) => value === undefined || known.includes(key));
const fitsFrameTape = (f: FrameInput) =>
  hasOnly(f, ['held', 'edges', 'commands', 'axes']) &&
  (f.edges ?? []).every((e) => hasOnly(e, ['button', 'down']));

// Objects with `held` are FrameInput and are validated as such (as GameHarness does): a
// malformed one is refused, not stored as a generic value.
const isFrameInput = (v: unknown): v is FrameInput => {
  if (typeof v !== 'object' || v === null || Array.isArray(v) || !('held' in v)) return false;
  validateFrameInput(v as FrameInput);
  return true;
};

const sameAxes = (a: readonly number[] | undefined, b: readonly number[] | undefined) =>
  (a?.length ?? 0) === (b?.length ?? 0) && (a ?? []).every((v, i) => v === b![i]);

function encodeFrameTape(seed: number, inputs: readonly FrameInput[]): TapeFileV2 {
  const frames: EncodedFrame[] = [];
  let analog = false;
  for (const f of inputs) {
    const last = frames[frames.length - 1];
    const axes = f.axes?.length ? [...f.axes] : undefined;
    if (axes) analog = true;
    if (isPlain(f)) {
      if (Array.isArray(last) && last[1] === f.held && sameAxes(last[2], axes)) last[0]++;
      else frames.push(axes ? [1, f.held, axes] : [1, f.held]);
      continue;
    }
    const entry: EncodedFrame = { h: f.held };
    if (f.edges?.length) entry.e = f.edges.flatMap((e) => [e.button, e.down ? 1 : 0]);
    if (f.commands?.length) entry.c = [...f.commands];
    if (axes) entry.a = axes;
    frames.push(entry);
  }
  return { format: TAPE_FORMAT, version: analog ? AXIS_TAPE_VERSION : TAPE_VERSION, seed, frames };
}

function encodeGenericTape<Input, Start>(
  seed: Start,
  inputs: readonly Input[],
): TapeFileV3<Input, Start> {
  canonicalString(seed);
  const frames: [number, Input][] = [];
  let lastKey: string | null = null;
  for (const input of inputs) {
    const key = canonicalString(input); // plain data only
    const last = frames[frames.length - 1];
    if (last && key === lastKey) last[0]++;
    else frames.push([1, structuredClone(input)]);
    lastKey = key;
  }
  return {
    format: TAPE_FORMAT,
    version: GENERIC_TAPE_VERSION,
    seed: structuredClone(seed),
    frames,
  };
}

// Version 2 (4 with axes) for FrameInput tapes with an integer seed, version 3 otherwise.
// The first signature is for plain FrameInput: inputs with more fields give version 3.
function encodeTape(tape: InputTape<FrameInput>): TapeFileV2;
function encodeTape<Input, Start>(
  tape: InputTape<Input, Start>,
): TapeFileV2 | TapeFileV3<Input, Start>;
function encodeTape<Input, Start>(
  tape: InputTape<Input, Start>,
): TapeFileV2 | TapeFileV3<Input, Start> {
  let allFrames = true;
  for (const input of tape.inputs)
    if (!isFrameInput(input) || !fitsFrameTape(input)) allFrames = false;
  if (Number.isInteger(tape.seed) && allFrames)
    return encodeFrameTape(tape.seed as number, tape.inputs as unknown as FrameInput[]);
  return encodeGenericTape(tape.seed, tape.inputs);
}

// `analog`: a version-4 tape, whose frames may carry axes.
function decodeFrames(frames: unknown, maxFrames: number, analog: boolean): FrameInput[] {
  if (!Array.isArray(frames)) throw new RangeError('tape frames');
  const out: FrameInput[] = [];
  const axesOf = (a: unknown): number[] | undefined => {
    if (a === undefined) return undefined;
    if (!analog || !Array.isArray(a)) throw new RangeError('tape axes');
    return a.length ? [...(a as number[])] : undefined;
  };
  for (const entry of frames as unknown[]) {
    if (Array.isArray(entry)) {
      const [count, held] = entry as number[];
      if (!Number.isInteger(count) || count! < 1 || (entry.length !== 2 && entry.length !== 3))
        throw new RangeError('tape run');
      const axes = axesOf(entry[2]);
      if (out.length + count! > maxFrames)
        throw new RangeError(`tape longer than ${maxFrames} frames`);
      const frame = (): FrameInput => (axes ? { held: held!, axes: [...axes] } : { held: held! });
      validateFrameInput(frame());
      for (let i = 0; i < count!; i++) out.push(frame());
      continue;
    }
    const { h, e, c, a } = (entry ?? {}) as { h: number; e?: number[]; c?: string[]; a?: unknown };
    const f: FrameInput = { held: h };
    if (e !== undefined) {
      if (!Array.isArray(e) || e.length % 2) throw new RangeError('tape edges');
      f.edges = [];
      for (let i = 0; i < e.length; i += 2) {
        if (e[i + 1] !== 0 && e[i + 1] !== 1) throw new RangeError('tape edge direction');
        f.edges.push({ button: e[i]!, down: e[i + 1] === 1 });
      }
    }
    if (c !== undefined) {
      if (!Array.isArray(c)) throw new RangeError('tape commands');
      f.commands = [...c];
    }
    const axes = axesOf(a);
    if (axes) f.axes = axes;
    if (out.length >= maxFrames) throw new RangeError(`tape longer than ${maxFrames} frames`);
    out.push(validateFrameInput(f));
  }
  return out;
}

function decodeGenericFrames<Input>(
  frames: unknown,
  maxFrames: number,
  input: (v: unknown) => Input,
): Input[] {
  if (!Array.isArray(frames)) throw new RangeError('tape frames');
  const out: Input[] = [];
  for (const entry of frames as unknown[]) {
    if (!Array.isArray(entry) || entry.length !== 2) throw new RangeError('tape run');
    const count = entry[0] as number;
    if (!Number.isInteger(count) || count < 1) throw new RangeError('tape run');
    if (out.length + count > maxFrames)
      throw new RangeError(`tape longer than ${maxFrames} frames`);
    canonicalString(entry[1]); // plain data only
    const value = input(structuredClone(entry[1]));
    for (let i = 0; i < count; i++) out.push(i ? structuredClone(value) : value);
  }
  return out;
}

const defaultInput = (v: unknown) => validateFrameInput(v as FrameInput);
const defaultStart = (v: unknown) => {
  if (!Number.isInteger(v)) throw new RangeError('tape seed');
  return v as number;
};

// Any supported tape shape → a tape. Inputs and start go through the `input` and `start`
// validators (FrameInput and an integer seed by default). Throws RangeError for anything else.
function decodeTape(data: unknown, options?: DecodeTapeOptions): InputTape<FrameInput>;
function decodeTape<Input, Start = number>(
  data: unknown,
  options: DecodeTapeOptions<Input, Start>,
): InputTape<Input, Start>;
function decodeTape<Input, Start>(
  data: unknown,
  options: DecodeTapeOptions<Input, Start> = {},
): InputTape<Input, Start> {
  const maxFrames = options.maxFrames ?? DEFAULT_MAX_TAPE_FRAMES;
  const input = options.input ?? (defaultInput as unknown as (v: unknown) => Input);
  const start = options.start ?? (defaultStart as unknown as (v: unknown) => Start);
  if (typeof data !== 'object' || data === null) throw new RangeError('tape');
  const d = data as Record<string, unknown>;
  if (d.seed === undefined) throw new RangeError('tape seed');
  canonicalString(d.seed);
  const seed = start(structuredClone(d.seed));
  if (d.format === TAPE_FORMAT) {
    if (d.version === GENERIC_TAPE_VERSION)
      return { seed, inputs: decodeGenericFrames(d.frames, maxFrames, input) };
    if (d.version !== TAPE_VERSION && d.version !== AXIS_TAPE_VERSION)
      throw new RangeError(`unsupported tape version ${String(d.version)}`);
    const analog = d.version === AXIS_TAPE_VERSION;
    return { seed, inputs: decodeFrames(d.frames, maxFrames, analog).map((f) => input(f)) };
  }
  if (!Array.isArray(d.inputs)) throw new RangeError('tape inputs');
  if ((d.inputs as unknown[]).length > maxFrames)
    throw new RangeError(`tape longer than ${maxFrames} frames`);
  const inputs = d.inputs as unknown[];
  if (inputs.every((x) => typeof x === 'number'))
    return { seed, inputs: framesFromHeldMasks(inputs as number[]).map((f) => input(f)) };
  return {
    seed,
    inputs: inputs.map((x) => (canonicalString(x), input(structuredClone(x)))),
  };
}

export {
  TAPE_FORMAT,
  TAPE_VERSION,
  GENERIC_TAPE_VERSION,
  AXIS_TAPE_VERSION,
  DEFAULT_MAX_TAPE_FRAMES,
  DecodeTapeOptions,
  EncodedFrame,
  TapeFileV2,
  TapeFileV3,
  encodeTape,
  decodeTape,
};
