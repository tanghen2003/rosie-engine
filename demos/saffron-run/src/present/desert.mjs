// @ts-check
// The desert floor as one rotation plane: the whole WORLD x WORLD square, trail and all, on a
// map of 2048 x 2048 pixels (two units each) that repeats to the horizon. Sand comes from a
// few characters in patches of light and dark; only the trail's edges need their own.
import { TRAIL_HALF } from '../content/trail.mjs';
import { TRAIL, gap, length } from '../sim/course.mjs';
import { WORLD } from '../content/tuning.mjs';
import { drawPlane } from './tiles.mjs';

const UNIT = 2;
const SIDE = WORLD / UNIT;
const CHAR = 16;

// The pieces of trail near enough to a character to show on it.
/** @param {number} x @param {number} z */
const piecesNear = (x, z) =>
  TRAIL.flatMap((a, i) => {
    const b = TRAIL[(i + 1) % TRAIL.length];
    const near = length(gap(x, a.x), gap(z, a.z)) < TRAIL_HALF + 110;
    return near ? [[a.x, a.z, b.x - a.x, b.z - a.z]] : [];
  });

// How far (x, z) is from the nearest of the pieces.
/** @param {number[][]} pieces @param {number} x @param {number} z */
function distance(pieces, x, z) {
  let best = WORLD * WORLD;
  for (const [ax, az, dx, dz] of pieces) {
    const px = gap(x, ax),
      pz = gap(z, az),
      all = dx * dx + dz * dz;
    const on = Math.max(0, Math.min(1, (px * dx + pz * dz) / all));
    const ox = px - dx * on,
      oz = pz - dz * on;
    best = Math.min(best, ox * ox + oz * oz);
  }
  return Math.sqrt(best);
}

// 0..3, changing slowly over the desert: which sand a character has.
/** @param {number} cx @param {number} cy */
function patch(cx, cy) {
  const n = SIDE / CHAR / 8; // corners of the patches, a side
  const value = (/** @type {number} */ x, /** @type {number} */ y) =>
    (Math.imul((x % n) * 31 + (y % n) * 57 + 11, 2654435761) >>> 24) & 255;
  const x = cx >> 3,
    y = cy >> 3,
    fx = cx & 7,
    fy = cy & 7;
  const top = value(x, y) * (8 - fx) + value(x + 1, y) * fx,
    low = value(x, y + 1) * (8 - fx) + value(x + 1, y + 1) * fx;
  return Math.min(3, (top * (8 - fy) + low * fy) >> 12);
}

// Sand: ripples that lean, with more dark grains the higher the patch.
/** @param {number} x @param {number} y @param {number} shade */
function sand(x, y, shade) {
  const ripple = (y + (((x & 15) * 3) >> 3) + ((x >> 3) & 1)) & 7;
  const dot = (x * 5 + y * 11) % 16;
  if (ripple === 0) return dot < 10 - shade * 2 ? 5 : 1;
  if (ripple === 4) return 3 + (dot < shade * 4 ? 1 : 0);
  return dot < shade * 4 + 1 ? 3 : dot < shade * 3 + 7 ? 2 : 1;
}

/** @param {number} x @param {number} y @param {number} d distance from the middle */
function trail(x, y, d) {
  if (d > TRAIL_HALF - 8) return (x * 3 + y * 5) % 16 < 5 ? 11 : 10;
  const dot = (x * 7 + y * 3) % 16;
  if (d > 30 && d < 42) return dot < 6 ? 8 : 9;
  return dot < 3 ? 8 : dot < 9 ? 7 : 6;
}

function drawDesert() {
  /** @type {number[][]} */
  let pieces = [];
  let shade = 0;
  return drawPlane(SIDE, SIDE, CHAR, (px, py) => {
    if (px % CHAR === 0 && py % CHAR === 0) {
      pieces = piecesNear((px + 8) * UNIT, -(py + 8) * UNIT);
      shade = patch(px / CHAR, py / CHAR);
    }
    if (pieces.length) {
      const d = distance(pieces, px * UNIT, -py * UNIT);
      if (d < TRAIL_HALF) return trail(px, py, d);
    }
    return sand(px, py, shade);
  });
}

const DESERT = drawDesert();

export { DESERT, UNIT };
