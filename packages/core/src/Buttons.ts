// Reading a frame's input by button name instead of by bit.
//
// A FrameInput stores buttons as bits (`held`, and one bit per edge), which keeps tapes
// small. A ButtonSet names those bits once, for a controller layout, and reads them back:
//
//   const pad = buttonSet({ A: 1, B: 2, Left: 64, Right: 128 });
//   pad.held(input, 'Right')        // down when the frame was sampled
//   pad.pressed(input, 'A')         // went down during the frame (a tap counts)
//   pad.released(input, 'A')        // went up during the frame (a tap counts)
//   pad.axis(input, 'Left', 'Right') // -1, 0 or 1
//
// A plain number is read as `{ held: number }` (no edges), so games that store held
// masks work too. The tape format does not change.
import { FrameInput, frameEdgeMasks } from './FrameInput.js';

type ButtonLayout = Readonly<Record<string, number>>;

interface ButtonSet<Name extends string> {
  readonly names: readonly Name[];
  // The bit of one button, or the mask of several.
  bit(name: Name): number;
  mask(names: readonly Name[]): number;
  // Button names whose bits are set in `mask`, in layout order.
  namesOf(mask: number): Name[];
  held(input: FrameInput | number, name: Name): boolean;
  pressed(input: FrameInput | number, name: Name): boolean;
  released(input: FrameInput | number, name: Name): boolean;
  // Any of the names held / pressed.
  anyHeld(input: FrameInput | number, names: readonly Name[]): boolean;
  anyPressed(input: FrameInput | number, names: readonly Name[]): boolean;
  // +1 when only `positive` is held, -1 when only `negative` is, otherwise 0.
  axis(input: FrameInput | number, negative: Name, positive: Name): -1 | 0 | 1;
  // Physical input ids → button names, as the button bits InputMapper takes.
  bindings(map: Readonly<Record<string, Name>>): Record<string, number>;
}

function isBit(n: number) {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0 && n <= 0x80000000;
}

function buttonSet<const L extends ButtonLayout>(layout: L): ButtonSet<Extract<keyof L, string>> {
  type Name = Extract<keyof L, string>;
  const names = Object.keys(layout) as Name[];
  const seen = new Set<number>();
  for (const n of names) {
    const b = layout[n]!;
    if (!isBit(b)) throw new RangeError(`button ${n}: ${b} is not a single bit`);
    if (seen.has(b)) throw new RangeError(`button ${n}: bit ${b} used twice`);
    seen.add(b);
  }
  const bit = (name: Name): number => {
    const b = layout[name];
    if (b === undefined) throw new RangeError(`button ${String(name)}`);
    return b;
  };
  const heldMask = (input: FrameInput | number) => (typeof input === 'number' ? input : input.held);
  const edges = (input: FrameInput | number) =>
    typeof input === 'number' ? { pressed: 0, released: 0 } : frameEdgeMasks(input);
  const mask = (list: readonly Name[]) => list.reduce((m, n) => (m | bit(n)) >>> 0, 0);
  const held = (input: FrameInput | number, name: Name) => (heldMask(input) & bit(name)) !== 0;
  return {
    names,
    bit,
    mask,
    namesOf: (m) => names.filter((n) => (m & layout[n]!) !== 0),
    held,
    pressed: (input, name) => (edges(input).pressed & bit(name)) !== 0,
    released: (input, name) => (edges(input).released & bit(name)) !== 0,
    anyHeld: (input, list) => (heldMask(input) & mask(list)) !== 0,
    anyPressed: (input, list) => (edges(input).pressed & mask(list)) !== 0,
    axis: (input, negative, positive) =>
      ((held(input, positive) ? 1 : 0) - (held(input, negative) ? 1 : 0)) as -1 | 0 | 1,
    bindings: (map) => Object.fromEntries(Object.entries(map).map(([id, n]) => [id, bit(n)])),
  };
}

export { ButtonLayout, ButtonSet, buttonSet };
