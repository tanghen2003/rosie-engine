// @ts-check
// The course worked out from its data, once: the trail as a closed chain of points, the
// gates on it, and the rocks and palms beside it. Everything is in whole world units, and
// distances go the short way round the repeating desert.
import { fixedAtan2, fixedVector, isqrt } from '@rosie-engine/core';
import { CORNERS, TRAIL_HALF, DEVILS, TRAIL_STONES } from '../content/trail.mjs';
import { GATE, WORLD } from '../content/tuning.mjs';

/** @typedef {{ x: number, z: number, heading: number }} Spot a place and the way on from it */
/** @typedef {{ x: number, z: number, r: number, kind: 'rock' | 'palm', look: number }} Thing */

// Points in a bend.
const STEPS = 16;

// a - b the short way round, in units (or in sub-units, with `size` WORLD * SUB).
const gap = (/** @type {number} */ a, /** @type {number} */ b, size = WORLD) =>
  ((a - b + size / 2) & (size - 1)) - size / 2;
const length = (/** @type {number} */ x, /** @type {number} */ z) => isqrt(x * x + z * z);

// A quadratic B-spline: every bend runs from halfway to its corner to halfway to the next.
/** @returns {Spot[]} */
function curve() {
  const n = CORNERS.length;
  const points = CORNERS.flatMap((c, i) => {
    const before = CORNERS[(i + n - 1) % n],
      after = CORNERS[(i + 1) % n];
    return Array.from({ length: STEPS }, (_, k) => {
      const q = STEPS - k;
      return [0, 1].map((a) =>
        Math.trunc(
          (q * q * (before[a] + c[a]) + 4 * k * q * c[a] + k * k * (c[a] + after[a])) /
            (2 * STEPS * STEPS),
        ),
      );
    });
  });
  return points.map(([x, z], i) => {
    const [x1, z1] = points[(i + 1) % points.length];
    return { x, z, heading: fixedAtan2(x1 - x, z1 - z) };
  });
}

const TRAIL = curve();
const GATES = CORNERS.map((_, i) => TRAIL[i * STEPS + STEPS / 2]);
const at = (/** @type {number} */ gate, /** @type {number} */ on) =>
  TRAIL[(gate * STEPS + STEPS / 2 + on) % TRAIL.length];
const DEVIL_SPOTS = DEVILS.map(([gate, on]) => at(gate, on));

// The place `side` units to the right of a spot.
/** @param {Spot} s @param {number} side */
function beside(s, side) {
  const [z, x] = fixedVector(s.heading + 1024, side);
  return { x: (s.x + x) & (WORLD - 1), z: (s.z + z) & (WORLD - 1) };
}

// How far (x, z) is from the middle of the trail, in units.
/** @param {number} x @param {number} z */
function fromTrail(x, z) {
  let best = WORLD;
  TRAIL.forEach((a, i) => {
    const b = TRAIL[(i + 1) % TRAIL.length];
    const dx = b.x - a.x,
      dz = b.z - a.z,
      px = gap(x, a.x),
      pz = gap(z, a.z);
    const all = dx * dx + dz * dz,
      on = Math.min(all, Math.max(0, px * dx + pz * dz));
    const ox = px - Math.trunc((dx * on) / all),
      oz = pz - Math.trunc((dz * on) / all);
    best = Math.min(best, length(ox, oz));
  });
  return best;
}

// Rocks and palms, always the same: by the trail at first, then anywhere, but never on it or
// on each other.
/** @returns {Thing[]} */
function scatter() {
  let seed = 77;
  const rand = (/** @type {number} */ n) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % n;
  };
  /** @type {Thing[]} */
  const things = TRAIL_STONES.map(([gate, on, side], look) => ({
    ...beside(at(gate, on), side),
    r: 20,
    kind: 'rock',
    look,
  }));
  for (let tries = 0; things.length < 84 && tries < 2000; tries++) {
    const near = things.length < 60;
    const side = (rand(2) ? 1 : -1) * (TRAIL_HALF + 50 + rand(240));
    const p = near ? beside(TRAIL[rand(TRAIL.length)], side) : { x: rand(WORLD), z: rand(WORLD) };
    if (fromTrail(p.x, p.z) < TRAIL_HALF + 44) continue;
    if (things.some((t) => length(gap(p.x, t.x), gap(p.z, t.z)) < 110)) continue;
    const palm = rand(5) < 2;
    things.push({ ...p, r: palm ? 8 : 26 + rand(20), kind: palm ? 'palm' : 'rock', look: rand(3) });
  }
  return things;
}

const THINGS = scatter();
// The gates' posts, two each.
const POSTS = GATES.flatMap((g) =>
  [-GATE.half, GATE.half].map((side) => ({ ...beside(g, side), r: GATE.post })),
);

export { TRAIL, STEPS, GATES, DEVIL_SPOTS, THINGS, POSTS, gap, length, beside, fromTrail };
