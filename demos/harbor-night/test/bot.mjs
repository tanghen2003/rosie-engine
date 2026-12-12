// A bot that plays Harbor Night from the title to the exit gate: it presses Start, then
// walks a list of cell centers. Some legs use the d-pad, some the analog stick, one is
// walked crouching, so the test covers every way of moving.
import { CELL_SHIFT } from '../src/content/tuning.mjs';
import { PAD } from '../src/sim/pad.mjs';

const ROUTE = [
  [5, 11],
  [5, 7],
  [9, 7],
  [9, 6],
  [15, 6],
  [15, 3],
  [21, 3],
  [21, 0],
];
const CLOSE = 48; // sub-units: near enough to a waypoint to take the next
const sign = (v) => (v > CLOSE ? 1 : v < -CLOSE ? -1 : 0);

function createBot() {
  let leg = 0,
    prev = 0;
  // Edges from the change in held buttons, as InputMapper would record them.
  const frame = (held, axes) => {
    const edges = [];
    for (let b = 1; b <= 64; b <<= 1)
      if ((held ^ prev) & b) edges.push({ button: b, down: !!(held & b) });
    prev = held;
    return axes ? { held, edges, axes } : { held, edges };
  };
  return (state) => {
    if (state.phase !== 'play') return frame(state.frame % 8 === 4 ? PAD.bit('Start') : 0);
    const [col, row] = ROUTE[Math.min(leg, ROUTE.length - 1)];
    const dx = sign((col << CELL_SHIFT) + 512 - state.player.x),
      dy = sign((row << CELL_SHIFT) + 512 - state.player.y);
    if (!dx && !dy && leg < ROUTE.length - 1) leg++;
    const crouch = leg === 4 ? PAD.bit('Crouch') : 0;
    if (leg % 2 === 1) return frame(crouch, [dx * 127, dy * 127]);
    const pad =
      (dx < 0 ? PAD.bit('Left') : dx > 0 ? PAD.bit('Right') : 0) |
      (dy < 0 ? PAD.bit('Up') : dy > 0 ? PAD.bit('Down') : 0);
    return frame(pad | crouch);
  };
}

export { createBot, ROUTE };
