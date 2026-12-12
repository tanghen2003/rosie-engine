// A bot that plays Harbor Night from the title to the exit gate without being noticed: it
// presses Start, then walks a route of cell centers. Before each leg it simulates the leg
// on a copy of the state (the game is deterministic, so the copy shows exactly what will
// happen); if a guard would notice it, it waits where it is and tries again later, or
// falls back to the previous point when waiting there would not be safe either. Some
// legs use the d-pad, some the analog stick; inside the buildings it keeps low.
import { CELL_SHIFT, GUARD } from '../src/content/tuning.mjs';
import { PAD } from '../src/sim/pad.mjs';
import { step } from '../src/sim/step.mjs';

// [column, row, keep low]
const ROUTE = [
  [5, 11, false],
  [5, 7, false],
  [7, 7, true],
  [7, 3, true],
  [1, 3, true],
  [1, 1, true], // the manifest
  [1, 3, true],
  [7, 3, true],
  [7, 7, true],
  [10, 7, true],
  [10, 6, true], // the checkpoint
  [12, 6, true],
  [13, 3, true], // behind the north watchman as he walks east
  [15, 3, true], // until he turns back west
  [21, 3, true],
  [21, 0, true], // the gate
];
const CLOSE = 48; // sub-units: near enough to a waypoint
const BAD = new Set(['heard', 'spotted', 'alarm', 'caught']);
const LOW = { held: PAD.bit('Crouch') };
const sign = (v) => (v > CLOSE ? 1 : v < -CLOSE ? -1 : 0);

const target = (leg) => [(ROUTE[leg][0] << CELL_SHIFT) + 512, (ROUTE[leg][1] << CELL_SHIFT) + 512];
function reached(s, leg) {
  const [x, y] = target(leg);
  return !sign(x - s.player.x) && !sign(y - s.player.y);
}

// The input that walks the leg: odd legs on the stick, even ones on the d-pad.
function steer(s, leg) {
  const [x, y] = target(leg),
    dx = sign(x - s.player.x),
    dy = sign(y - s.player.y),
    low = ROUTE[leg][2] ? PAD.bit('Crouch') : 0;
  if (leg % 2 === 1) return { held: low, axes: [dx * 127, dy * 127] };
  return {
    held:
      low |
      (dx < 0 ? PAD.bit('Left') : dx > 0 ? PAD.bit('Right') : 0) |
      (dy < 0 ? PAD.bit('Up') : dy > 0 ? PAD.bit('Down') : 0),
  };
}

// Whether staying low where it is for a while goes unnoticed.
function safeToWait(state) {
  const s = structuredClone(state);
  for (let k = 0; k < 150; k++) {
    if (step(s, LOW).some((e) => BAD.has(e.type))) return false;
    if (s.guards.some((g) => g.suspicion >= GUARD.notice >> 1)) return false;
  }
  return true;
}

// Whether walking the leg, then waiting low a moment at its end, goes unnoticed.
function safe(state, leg) {
  const s = structuredClone(state);
  let arrived = -1;
  for (let k = 0; k < 900; k++) {
    const events = step(s, arrived < 0 ? steer(s, leg) : LOW);
    if (events.some((e) => BAD.has(e.type))) return false;
    if (s.guards.some((g) => g.suspicion >= GUARD.notice >> 1)) return false;
    if (s.phase !== 'play') return true;
    if (arrived < 0 && reached(s, leg)) arrived = k;
    if (arrived >= 0 && k - arrived > 45) return true;
  }
  return true;
}

function createBot() {
  let leg = 0,
    go = false,
    wait = 0,
    waited = 0,
    prev = 0;
  // Edges from the change in held buttons, as InputMapper would record them.
  const frame = ({ held, axes }) => {
    const edges = [];
    for (let b = 1; b <= 64; b <<= 1)
      if ((held ^ prev) & b) edges.push({ button: b, down: !!(held & b) });
    prev = held;
    return axes ? { held, edges, axes } : { held, edges };
  };
  const bot = (s) => {
    if (s.phase !== 'play') return frame({ held: s.frame % 8 === 4 ? PAD.bit('Start') : 0 });
    if (go && reached(s, leg) && leg < ROUTE.length - 1) [leg, go] = [leg + 1, false];
    if (!go) {
      if (wait > 0) return (wait--, frame(LOW));
      go = safe(s, leg) || waited > 1800;
      if (!go && leg > 1 && !safeToWait(s)) [leg, go] = [leg - 2, true]; // back to the last point
      if (!go) return ((wait = 7), (waited += 8), frame(LOW));
      waited = 0;
    }
    return frame(steer(s, leg));
  };
  bot.leg = () => leg;
  return bot;
}

export { createBot, ROUTE };
