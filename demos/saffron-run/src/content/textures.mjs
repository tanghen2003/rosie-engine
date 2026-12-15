// @ts-check
// The sprite chip's textures, all made up here by code: whole pictures, as quads draw them.
import { quadColor } from '@rosie-engine/quad';

/** @typedef {[number, number, number]} Rgb */
/** @typedef {import('@rosie-engine/quad').QuadColors} Picture */

// A picture from a color for every texel; null is transparent.
/** @param {number} w @param {number} h @param {(x: number, y: number) => Rgb | null} color @returns {Picture} */
const picture = (w, h, color) => ({
  w,
  h,
  texels: Uint16Array.from({ length: w * h }, (_, i) => {
    const c = color(i % w, Math.floor(i / w));
    return c ? quadColor(c[0], c[1], c[2]) : 0;
  }),
});
// The same small unevenness everywhere, so that nothing is flat.
const grain = (/** @type {number} */ x, /** @type {number} */ y) =>
  ((x * 7 + y * 13 + ((x * y) >> 2)) % 5) * 4;
/** @param {Rgb} c @param {number} d @returns {Rgb} */
const lighter = ([r, g, b], d) =>
  /** @type {Rgb} */ ([r + d, g + d, b + d].map((v) => Math.max(0, Math.min(255, v))));

const stone = picture(32, 32, (x, y) => {
  const layer = (y + (((x * 5) >> 4) % 3)) % 9;
  const g = grain(x, y) - 8;
  return layer === 0 ? [96, 60, 52] : lighter([156, 100, 72], g + (layer < 3 ? 14 : 0));
});
const planks = picture(16, 32, (x, y) => {
  if (x % 5 === 4) return [84, 48, 32];
  return lighter([156, 96, 52], grain(x * 3, y >> 2) - 6 + (y % 16 === 0 ? -30 : 0));
});
const hullSide = picture(32, 16, (x, y) => {
  if (y < 4) return [232, 176, 64];
  if (y === 4) return [96, 40, 40];
  return lighter([168, 60, 52], grain(x >> 1, y) - 8 + (y > 12 ? -24 : 0));
});
const brickPost = picture(16, 64, (x, y) => {
  if (y % 8 === 7) return [104, 76, 72];
  return lighter(
    [204, 164, 120],
    grain(x, y >> 2) - 10 + ((x + (y >> 3) * 5) % 16 === 0 ? -40 : 0),
  );
});

// The sail: two cloths with a seam and a sun on them.
const sail = picture(32, 48, (x, y) => {
  const dx = x - 12,
    dy = y - 30;
  if (dx * dx + dy * dy < 44) return [248, 208, 88];
  if (y % 12 === 11) return [176, 72, 56];
  return lighter([240, 228, 204], (x >> 3) * -8 + grain(x, y));
});

// A gate's cloth: stripes with a lozenge, in the colors of a gate ahead, the next and one passed.
/** @param {Rgb} main @param {Rgb} trim */
const cloth = (main, trim) =>
  picture(32, 32, (x, y) => {
    if (y < 3 || y > 28 - ((x >> 2) & 1) * 3) return y > 28 ? null : trim;
    if (Math.abs(x - 16) + Math.abs(y - 15) < 9)
      return Math.abs(x - 16) + Math.abs(y - 15) < 5 ? main : trim;
    return lighter(main, (x & 8 ? -14 : 0) + grain(x, y >> 1) - 6);
  });
const cloths = {
  later: cloth([52, 128, 136], [200, 216, 196]),
  next: cloth([216, 72, 48], [252, 216, 96]),
};

// A date palm: ringed trunk, and fronds that hang from the top.
const palm = picture(64, 80, (x, y) => {
  const cx = 32 + (((y - 40) * (y - 40)) >> 8) - 4;
  for (let f = -3; f <= 3; f++) {
    // Each frond is a parabola from the crown.
    const along = (x - 30) * (f < 0 ? -1 : 1),
      reach = 30 - Math.abs(Math.abs(f) - 2) * 4;
    if (f === 0 || along < 0 || along > reach) continue;
    const a = Math.abs(f);
    const mid =
      18 - (a === 3 ? along : a === 2 ? along >> 1 : 0) + ((along * along) >> (a === 1 ? 5 : 5));
    const off = y - mid;
    if (off >= 0 && off < 5 - (along >> 3) + ((x * 3) & 3))
      return lighter([44, 116, 56], (off < 2 ? 34 : 0) + (x & 1) * 14);
  }
  if (y > 18 && Math.abs(x - cx) < 3 + (y > 72 ? 1 : 0))
    return lighter([136, 92, 56], (y % 5 === 0 ? -40 : 0) + (x < cx ? 22 : 0));
  return null;
});

const puff = picture(16, 16, (x, y) => {
  const r = (x - 8) * (x - 8) + (y - 8) * (y - 8) + ((x * 5 + y * 3) % 5) * 5;
  return r < 60 ? lighter([228, 184, 120], 20 - y * 3) : null;
});

// The dust devil: numbers into the color memory, so that the planes show through it. Its
// bands lean, and the presenter turns them by changing the 15 colors.
/** @type {import('@rosie-engine/quad').QuadBank} */
const devil = {
  w: 32,
  h: 64,
  colors: 16,
  texels: Uint8Array.from({ length: 32 * 64 }, (_, i) => {
    const x = i % 32,
      y = i >> 5;
    const half = 15 - ((y * 11) >> 6) + ((y >> 2) & 1),
      mid = 16 + (((y * 5) >> 3) % 5) - 2;
    const off = x - mid;
    if (Math.abs(off) > half - 1 || (Math.abs(off) > half - 4 && (x * 3 + y * 5) % 4 === 0))
      return 0;
    return 1 + (((((off * 12) / half) | 0) + ((y * 3) >> 2) + 60) % 15);
  }),
};

export { stone, planks, hullSide, brickPost, sail, cloths, palm, puff, devil };
