// Cinder Tide's painted art: textures made by small integer formulas instead of by hand,
// most of them with more than 15 colors (256-color textures): the Spindle wheel, the
// Tidewarden's hull and arms, the glow used for explosions and the sun, the drifting
// clouds, the far mesas and the sea. Noise comes from an integer hash, so every machine
// paints the same texels.

// 0..255 from a position and a seed.
function noise(/** @type {number} */ x, /** @type {number} */ y, seed = 0) {
  let h = Math.imul(x + 374761393 * seed, 668265263) ^ Math.imul(y, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return (h ^ (h >>> 16)) & 255;
}

// n colors from a to b, by integer steps.
function ramp(/** @type {number[]} */ a, /** @type {number[]} */ b, /** @type {number} */ n) {
  return Array.from({ length: n }, (_, i) =>
    a.map((v, j) => v + Math.trunc(((b[j] - v) * i) / (n - 1 || 1))),
  );
}

/**
 * A texture painted by pick(x, y) → color index (0 transparent).
 * @param {number} w @param {number} h @param {(x: number, y: number) => number} pick
 * @param {number[][]} colors @param {'all'} [semi]
 */
function paint(w, h, pick, colors, semi) {
  const texels = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) texels[y * w + x] = pick(x, y);
  return { w, h, texels, colors, semi };
}

const clamp = (/** @type {number} */ v, /** @type {number} */ lo, /** @type {number} */ hi) =>
  v < lo ? lo : v > hi ? hi : v;

// The Spindle: a bronze wheel with six spokes round a red hub, lit from the top left.
// Colors 1..24 bronze, 25..32 hub glow, 33 the outline.
const SPINDLE_ART = paint(
  32,
  32,
  (x, y) => {
    const dx = 2 * x - 31,
      dy = 2 * y - 31,
      d2 = dx * dx + dy * dy;
    const lit = clamp(12 - ((dx + dy) >> 2), 0, 23);
    if (d2 > 31 * 31) return 0;
    if (d2 > 28 * 28) return 33;
    if (d2 > 21 * 21) return 1 + clamp(lit + (noise(x, y, 9) > 220 ? 4 : 0), 0, 23);
    if (d2 < 9 * 9) return 25 + clamp(7 - (d2 >> 4), 0, 7);
    // Spokes: where the position lies near one of three lines through the center.
    const a = Math.abs(dy * 2),
      b = Math.abs(dx * 7 - dy * 4),
      c = Math.abs(dx * 7 + dy * 4);
    if (a < 14 || b < 26 || c < 26) return 1 + clamp(lit + 4, 0, 23);
    if (d2 > 19 * 19) return 33;
    return 0;
  },
  [
    ...ramp([60, 34, 20], [250, 210, 130], 24),
    ...ramp([120, 10, 20], [255, 240, 200], 8),
    [24, 12, 10],
  ],
);

// The Tidewarden's hull: a riveted dome with a glowing slit eye. Colors 1..48 the hull from
// shade to light, 49..64 the eye from deep red to white, 65 the outline.
const WARDEN_ART = paint(
  64,
  64,
  (x, y) => {
    const dx = 2 * x - 63,
      dy = 2 * y - 63,
      d2 = dx * dx + dy * dy;
    if (d2 > 62 * 62) return 0;
    if (d2 > 58 * 58) return 65;
    if (Math.abs(dy) < 8 && Math.abs(dx) < 34) return 49 + clamp(15 - Math.abs(dy) * 2, 0, 15);
    if (Math.abs(dy) < 11 && Math.abs(dx) < 38) return 65;
    let v = 40 - Math.trunc((d2 * 28) / (58 * 58)) - ((dx + dy * 2) >> 3);
    const ring = Math.abs(d2 - 44 * 44) < 120;
    if (ring || (Math.abs(dx) < 2 && dy < -12) || (Math.abs(dx) < 2 && dy > 12)) v -= 14;
    if (ring && ((x * 7 + y * 3) & 15) === 0) v += 22;
    if (noise(x, y, 3) > 245) v += 6;
    return 1 + clamp(v, 0, 47);
  },
  [
    ...ramp([22, 26, 40], [100, 110, 128], 24),
    ...ramp([110, 118, 132], [236, 230, 210], 24),
    ...ramp([110, 0, 16], [255, 140, 60], 10),
    ...ramp([255, 170, 90], [255, 255, 240], 6),
    [10, 10, 18],
  ],
);

// A Tidewarden arm: a gun pod pointing right (its angle 0), a pivot ring at the left.
// Colors 1..20 steel, 21..28 the muzzle glow, 29 the outline.
const ARM_ART = paint(
  32,
  32,
  (x, y) => {
    const dy = 2 * y - 31,
      px = 2 * x - 9,
      pivot = px * px + dy * dy;
    if (pivot < 8 * 8) return 21 + clamp(7 - (pivot >> 3), 0, 7);
    if (pivot < 10 * 10) return 29;
    if (x >= 26 && x <= 30 && Math.abs(dy) <= 4) return x === 30 ? 29 : 25;
    if (x >= 6 && x <= 26 && Math.abs(dy) <= 11) {
      if (Math.abs(dy) >= 10 || x === 26) return 29;
      const v = 14 - (dy >> 1) - (Math.abs(dy) > 6 ? 4 : 0) + ((x & 7) === 0 ? -5 : 0);
      return 1 + clamp(v, 0, 19);
    }
    return 0;
  },
  [
    ...ramp([30, 34, 46], [200, 214, 226], 20),
    ...ramp([255, 60, 20], [255, 250, 200], 8),
    [10, 10, 18],
  ],
);

// A round glow, bright in the middle: every texel semi-transparent, drawn added.
const GLOW_ART = paint(
  32,
  32,
  (x, y) => {
    const dx = 2 * x - 31,
      dy = 2 * y - 31,
      d2 = dx * dx + dy * dy;
    return d2 >= 31 * 31 ? 0 : 1 + Math.trunc((d2 * 24) / (31 * 31));
  },
  [...ramp([255, 255, 230], [255, 200, 80], 8), ...ramp([240, 150, 50], [40, 8, 4], 16)],
  'all',
);

// Cloud banks: soft lumps along the strip, light on top; drawn half and half.
const CLOUD_ART = paint(
  128,
  32,
  (x, y) => {
    let top = 32;
    for (let k = 0; k < 7; k++) {
      const cx = 8 + k * 18 + (noise(k, 0, 4) & 7),
        r = 7 + (noise(k, 1, 4) & 7),
        dx = x - cx;
      if (Math.abs(dx) < r)
        top = Math.min(top, 30 - r - Math.trunc((r * r - dx * dx) / (2 * r)) + 8);
    }
    if (y < top || y > 29) return 0;
    return (
      1 + clamp(Math.trunc(((y - top) * 6) / 14) + (noise(x >> 1, y >> 1, 5) > 200 ? 1 : 0), 0, 6)
    );
  },
  ramp([255, 214, 200], [140, 100, 150], 7),
  'all',
);

// The far mesas: flat-topped cliffs with strata, lit orange from the setting sun on the
// right. 64 rows; colors 1..40 by strata and light.
const MESA_TOPS = Array.from({ length: 256 }, (_, x) => {
  const block = x >> 5,
    edge = x & 31,
    h = 8 + (noise(block, 0, 7) % 30),
    slope = Math.min(edge, 31 - edge);
  return clamp(64 - h - Math.min(slope * 2, 14) + 14 + (noise(x, 1, 7) & 1), 6, 63);
});
const MESA_ART = paint(
  256,
  64,
  (x, y) => {
    const top = MESA_TOPS[x];
    if (y < top) return 0;
    const band = ((y + (noise(x >> 4, 0, 8) & 3)) >> 2) & 3,
      lit = (x & 31) > 20 && y - top < 8 ? 10 : 0,
      fade = Math.trunc(((y - top) * 12) / 64);
    return 1 + clamp(24 - fade - band * 3 + lit + (noise(x, y, 6) > 240 ? 2 : 0), 0, 39);
  },
  ramp([40, 22, 60], [255, 170, 110], 40),
);

// The sea: wave streaks that catch the sunset. 64 rows (near the horizon first); colors
// 1..48 from deep blue to sunset gold.
const SEA_ART = paint(
  256,
  64,
  (x, y) => {
    const n = noise(x >> 3, y, 2),
      crest = noise((x + y * 5) >> 2, y >> 1, 3);
    let v = 10 + (y >> 2) + (n >> 5);
    if (crest > 228) v += 18 - (y >> 3);
    if (crest < 20) v -= 6;
    return 1 + clamp(v, 0, 47);
  },
  [...ramp([20, 18, 56], [52, 60, 120], 24), ...ramp([90, 70, 130], [255, 196, 120], 24)],
);

export { SPINDLE_ART, WARDEN_ART, ARM_ART, GLOW_ART, CLOUD_ART, MESA_ART, SEA_ART };
