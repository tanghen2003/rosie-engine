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
import { frameEdgeMasks } from './FrameInput.js';
function isBit(n) {
    return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0 && n <= 0x80000000;
}
function buttonSet(layout) {
    const names = Object.keys(layout);
    const seen = new Set();
    for (const n of names) {
        const b = layout[n];
        if (!isBit(b))
            throw new RangeError(`button ${n}: ${b} is not a single bit`);
        if (seen.has(b))
            throw new RangeError(`button ${n}: bit ${b} used twice`);
        seen.add(b);
    }
    const bit = (name) => {
        const b = layout[name];
        if (b === undefined)
            throw new RangeError(`button ${String(name)}`);
        return b;
    };
    const heldMask = (input) => (typeof input === 'number' ? input : input.held);
    const edges = (input) => typeof input === 'number' ? { pressed: 0, released: 0 } : frameEdgeMasks(input);
    const mask = (list) => list.reduce((m, n) => (m | bit(n)) >>> 0, 0);
    const held = (input, name) => (heldMask(input) & bit(name)) !== 0;
    return {
        names,
        bit,
        mask,
        namesOf: (m) => names.filter((n) => (m & layout[n]) !== 0),
        held,
        pressed: (input, name) => (edges(input).pressed & bit(name)) !== 0,
        released: (input, name) => (edges(input).released & bit(name)) !== 0,
        anyHeld: (input, list) => (heldMask(input) & mask(list)) !== 0,
        anyPressed: (input, list) => (edges(input).pressed & mask(list)) !== 0,
        axis: (input, negative, positive) => ((held(input, positive) ? 1 : 0) - (held(input, negative) ? 1 : 0)),
        bindings: (map) => Object.fromEntries(Object.entries(map).map(([id, n]) => [id, bit(n)])),
    };
}
export { buttonSet };
