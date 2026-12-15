// @ts-check
// What is above the horizon: the sky's colors row by row, the low sun, clouds that drift, and
// the tableland far off. The three planes are a full turn round (2048 pixels), so they follow
// the camera; the land shimmers in the heat by moving each of its lowest rows aside.
import { fixedSin } from '@rosie-engine/core';
import { quadColor } from '@rosie-engine/quad';
import { DAY, DUSK } from '../content/colors.mjs';
import { drawPlane } from './tiles.mjs';

const ROUND = 2048;
const GROUND = 120; // the row of the planes' maps that lies on the horizon

// A wave that comes round once a turn, -64..64: sums of them make coasts and clouds.
const wave = (/** @type {number} */ x, /** @type {number} */ times, shift = 0) =>
  fixedSin(x * 2 * times + shift) >> 10;

// Flat-topped hills: a slow wave cut into steps, with steep sides.
/** @param {number} x */
function skyline(x) {
  const w = wave(x, 7) + wave(x, 11, 900) + (wave(x, 23, 300) >> 1);
  const step = w > 56 ? 34 : w > 10 ? 20 : w > -40 ? 9 : 3;
  return step + (wave(x, 61, 70) >> 5) + (wave(x, 151) >> 6);
}
const TOPS = Array.from({ length: ROUND }, (_, x) => GROUND - skyline(x));

const LAND = drawPlane(
  ROUND,
  128,
  8,
  (x, y) => {
    const down = y - TOPS[x];
    if (down < 0) return 0;
    if (y > GROUND - 4) return 1;
    if (down < 2) return 4;
    // Cracks run down the sides that fall away from the light.
    const shade = TOPS[(x + 5) % ROUND] > TOPS[x] + 2 || (x * 7 + (x >> 3)) % 11 === 0;
    if (shade) return (x + y) & 1 ? 5 : 3;
    return (down >> 2) % 3 === 2 ? 3 : 2;
  },
  1,
);

const CLOUDS = drawPlane(
  1024,
  128,
  8,
  (x, y) => {
    if (y > 110) return 0;
    const bank = ((y * 5) >> 4) - 12;
    const w =
      wave(x * 2, 2, y * 40) + wave(x * 2, 5, y * 90 + 700) + (wave(x * 2, 13, y * 160) >> 1);
    const v = w - 56 + bank - Math.abs(((y % 34) - 17) * 4);
    if (v < 0) return 0;
    return v < 14 ? ((x + y) & 1 ? 3 : 0) : v < 34 ? 2 : 1;
  },
  2,
);

const SUN_AT = [1536, 60]; // in the west
const SUN = drawPlane(
  ROUND,
  128,
  8,
  (x, y) => {
    const dx = x - SUN_AT[0],
      dy = y - SUN_AT[1];
    const r = dx * dx + dy * dy;
    return r < 170 ? 4 : r < 220 ? 5 : r < 290 && (x + y) & 1 ? 6 : 0;
  },
  2,
);

/** @param {number[]} a @param {number[]} b @param {number} t of 256 */
const between = (a, b, t) => a.map((v, i) => v + Math.trunc(((b[i] - v) * t) / 256));

// The back color of every row: the sky down to the horizon, then haze.
/** @param {number} height @param {number} horizon @param {number} dusk 0..256 */
function skyRows(height, horizon, dusk) {
  const [top, middle, low] = DAY.map((c, i) => between(c, DUSK[i], dusk));
  return Array.from({ length: height }, (_, y) => {
    const t = Math.trunc((Math.min(y, horizon) * 512) / Math.max(1, horizon));
    const [r, g, b] = t < 256 ? between(top, middle, t) : between(middle, low, t - 256);
    return quadColor(r, g, b) & 0x7fff;
  });
}

// How far each row of the land is moved aside by the heat: the lowest rows most.
/** @param {number} height @param {number} horizon @param {number} frame */
function shimmer(height, horizon, frame) {
  return Array.from({ length: height }, (_, y) => {
    const up = horizon - y;
    if (up < 0 || up > 16) return 0;
    return (fixedSin(frame * 70 + y * 900) * (20 - up)) >> 20;
  });
}

export { LAND, CLOUDS, SUN, GROUND, skyRows, shimmer };
