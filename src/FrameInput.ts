// Lossless per-frame input record.
//
// A held-button mask per frame loses information: a press and release inside one frame
// (a tap) leaves no trace, and the order of changes within a frame is gone. FrameInput
// keeps both, plus host commands, while `held` keeps the old meaning.
//
//   held      buttons down when the frame was sampled (same as the old number mask)
//   edges     every button change since the previous frame, in the order it happened;
//             each edge is one button bit
//   commands  host-level requests for this frame (e.g. 'reset', 'clear-input'), in order;
//             their meaning belongs to the game
//   axes      analog positions when the frame was sampled (sticks, triggers), one integer
//             per axis from AXIS_MIN to AXIS_MAX; absent means every axis is 0. The host
//             quantizes before recording, so a replay sees exactly the same numbers.
//
// Tapes of plain masks (version 1) convert with `framesFromHeldMasks`; edges are derived
// from mask changes, so a version-1 tape replays exactly as before.
type InputEdge = { button: number; down: boolean };
type FrameInput = { held: number; edges?: InputEdge[]; commands?: string[]; axes?: number[] };

const AXIS_MIN = -128;
const AXIS_MAX = 127;

function isAxisValue(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) >= AXIS_MIN && (n as number) <= AXIS_MAX;
}

function isSingleBit(n: number) {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0 && n <= 0x80000000;
}

// Throws a RangeError describing the first problem; returns the input unchanged.
function validateFrameInput(input: FrameInput): FrameInput {
  if (typeof input !== 'object' || input === null) throw new RangeError('frame input');
  if (!Number.isInteger(input.held) || input.held < 0) throw new RangeError('frame input held');
  if (input.edges !== undefined && !Array.isArray(input.edges))
    throw new RangeError('frame input edges');
  if (input.commands !== undefined && !Array.isArray(input.commands))
    throw new RangeError('frame input commands');
  for (const e of input.edges ?? [])
    if (!isSingleBit(e.button) || typeof e.down !== 'boolean')
      throw new RangeError('frame input edge');
  for (const c of input.commands ?? [])
    if (typeof c !== 'string' || !c) throw new RangeError('frame input command');
  if (input.axes !== undefined) {
    if (!Array.isArray(input.axes)) throw new RangeError('frame input axes');
    for (const a of input.axes) if (!isAxisValue(a)) throw new RangeError('frame input axis');
  }
  return input;
}

// Buttons that went down / up at least once during the frame (taps count as both).
function frameEdgeMasks(input: FrameInput): { pressed: number; released: number } {
  let pressed = 0,
    released = 0;
  for (const e of input.edges ?? []) {
    if (e.down) pressed |= e.button;
    else released |= e.button;
  }
  return { pressed, released };
}

// One axis of a frame, AXIS_MIN..AXIS_MAX; 0 when the frame has no such axis. A plain
// number (a held mask) has no axes.
function frameAxis(input: FrameInput | number, index: number): number {
  return typeof input === 'number' ? 0 : (input.axes?.[index] ?? 0);
}

// Version-1 tape (held masks) → frame inputs. Edges come from mask changes, lowest bit first,
// releases before presses; the previous mask before frame 0 is `initial`.
function framesFromHeldMasks(masks: readonly number[], initial = 0): FrameInput[] {
  let prev = initial;
  return masks.map((held) => {
    if (!Number.isInteger(held) || held < 0) throw new RangeError('input mask');
    const edges: InputEdge[] = [];
    const released = (prev & ~held) >>> 0,
      pressed = (held & ~prev) >>> 0;
    for (let bit = 1; bit !== 0 && bit <= released; bit = (bit << 1) >>> 0)
      if (released & bit) edges.push({ button: bit, down: false });
    for (let bit = 1; bit !== 0 && bit <= pressed; bit = (bit << 1) >>> 0)
      if (pressed & bit) edges.push({ button: bit, down: true });
    prev = held;
    return edges.length ? { held, edges } : { held };
  });
}

// Frame inputs → held masks (drops taps and commands; for comparing with version-1 tapes).
function heldMasks(frames: readonly FrameInput[]): number[] {
  return frames.map((f) => f.held);
}

export {
  InputEdge,
  FrameInput,
  AXIS_MIN,
  AXIS_MAX,
  validateFrameInput,
  frameAxis,
  frameEdgeMasks,
  framesFromHeldMasks,
  heldMasks,
};
