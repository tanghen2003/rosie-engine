// @ts-check
// The gallery's textures, drawn in code: texels are 4-bit indexes into a table of up to 15
// colors (index 0 is transparent). Every pattern is original. Noise comes from an integer
// hash, so it is the same on every machine. The painting is an RGBA picture; the
// presenter makes its 16-color, 256-color and direct-color textures from it. No imports.

const rgb15 = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) =>
  (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10);

// 0..255 from texel position and a seed.
function noise(/** @type {number} */ x, /** @type {number} */ y, seed = 0) {
  let h = Math.imul(x + 374761393 * seed, 668265263) ^ Math.imul(y, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return (h ^ (h >>> 16)) & 255;
}

/**
 * A size x size texture from a function of (x, y) → color index, and its color table.
 * @param {number} size @param {(x: number, y: number) => number} pick
 * @param {number[][]} colors [r, g, b] for indexes 1, 2, ...
 */
function texture(size, pick, colors) {
  const texels = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) texels[y * size + x] = pick(x, y);
  const clut = new Uint16Array(16);
  colors.forEach(([r, g, b], i) => (clut[i + 1] = rgb15(r, g, b) || 1));
  return { w: size, h: size, shift: 31 - Math.clz32(size), texels, clut };
}

// Warm plaster with a faint speckle and a panel line every 64 texels.
const plaster = texture(
  64,
  (x, y) => (y >= 62 ? 1 : noise(x, y, 1) > 232 ? 2 : noise(x >> 3, y >> 3, 2) > 150 ? 3 : 4),
  [
    [96, 84, 70],
    [176, 164, 146],
    [150, 138, 120],
    [160, 148, 130],
  ],
);

// Floor tiles: two-tone stone squares of 32 texels with grout and veins.
const floor = texture(
  64,
  (x, y) => {
    if ((x & 31) === 0 || (y & 31) === 0) return 1;
    const dark = ((x >> 5) ^ (y >> 5)) & 1;
    const vein = noise((x + y) >> 2, (x - y) >> 3, 3) > 236;
    return dark ? (vein ? 3 : 2) : vein ? 5 : 4;
  },
  [
    [40, 36, 34],
    [88, 80, 74],
    [116, 106, 98],
    [176, 168, 152],
    [146, 138, 126],
  ],
);

// The mosaic: an 8-texel checker of cream and terracotta with dark joints and a blue
// border every 64 texels. Straight lines show the affine bend best.
const mosaic = texture(
  64,
  (x, y) => {
    if (x < 3 || y < 3) return 4;
    if ((x & 7) === 0 || (y & 7) === 0) return 3;
    return ((x >> 3) ^ (y >> 3)) & 1 ? 2 : 1;
  },
  [
    [232, 218, 184],
    [178, 76, 50],
    [34, 30, 28],
    [40, 76, 150],
  ],
);

// Bricks for the pillars: 16 x 8 texels, offset every other row.
const brick = texture(
  64,
  (x, y) => {
    const row = y >> 3,
      xx = (x + (row & 1) * 8) & 15;
    if ((y & 7) === 7 || xx === 15) return 1;
    return noise((x + (row & 1) * 8) >> 4, row, 4) > 150 ? 2 : noise(x, y, 5) > 220 ? 4 : 3;
  },
  [
    [70, 62, 56],
    [150, 64, 44],
    [172, 80, 54],
    [196, 112, 80],
  ],
);

// Bright colors for the strips behind the glass: white, black, red, green, blue, yellow,
// grey and cyan.
const BAR_COLORS = [
  [240, 240, 240],
  [16, 16, 16],
  [220, 40, 40],
  [40, 200, 60],
  [40, 70, 230],
  [240, 220, 40],
  [128, 128, 128],
  [40, 210, 220],
];

// White marble with grey veins, for the statues.
const marble = texture(
  64,
  (x, y) => {
    const v = noise((x + y) >> 3, (y - (x >> 1)) & 63, 6);
    return v > 244 ? 3 : v > 200 ? 2 : 1;
  },
  [
    [220, 216, 206],
    [184, 180, 172],
    [120, 118, 116],
  ],
);

// A tapestry of small diamonds in gold and red: fine lines that shimmer when they snap.
const tapestry = texture(
  64,
  (x, y) => {
    const d = (Math.abs((x & 15) - 8) + Math.abs((y & 15) - 8)) & 15;
    return d === 7 ? 1 : d < 3 ? 2 : (x >> 4) & 1 ? 3 : 4;
  },
  [
    [236, 196, 80],
    [250, 236, 180],
    [120, 30, 40],
    [90, 24, 56],
  ],
);

// An atlas of four 64 x 64 quarters: blue checker, rings, waves and dots. A texture window
// repeats one 32 x 32 corner of it.
const atlas = texture(
  128,
  (x, y) => {
    const q = (y >> 6) * 2 + (x >> 6),
      lx = x & 63,
      ly = y & 63;
    if (q === 0) return ((lx >> 2) ^ (ly >> 2)) & 1 ? 1 : 2;
    if (q === 1) {
      const dx = (lx & 31) - 16,
        dy = (ly & 31) - 16;
      return ((dx * dx + dy * dy) >> 6) & 1 ? 3 : 4;
    }
    if (q === 2) return ((ly + (Math.abs((lx & 15) - 8) >> 1)) >> 2) & 1 ? 5 : 6;
    const ax = (lx & 7) - 4,
      ay = (ly & 7) - 4;
    return ax * ax + ay * ay < 6 ? 7 : 8;
  },
  [
    [230, 236, 250],
    [40, 80, 170],
    [250, 210, 70],
    [190, 60, 40],
    [40, 150, 170],
    [20, 50, 90],
    [240, 120, 160],
    [60, 30, 70],
  ],
);

// The painting, 128 x 128 RGBA: a sunset over the sea with a sun, its path on the water
// and dark headlands. Smooth gradients, so the color depth shows.
function paintingRgba() {
  const S = 128,
    out = new Uint8Array(S * S * 4),
    horizon = 78;
  const mix = (/** @type {number[]} */ a, /** @type {number[]} */ b, t = 0, d = 1) =>
    a.map((v, i) => v + Math.trunc(((b[i] - v) * t) / d));
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      let c;
      const dx = x - 84,
        dy = y - 60,
        r2 = dx * dx + dy * dy;
      if (y < horizon) {
        c = mix([28, 24, 92], [250, 150, 70], y, horizon);
        if (r2 < 13 * 13) c = [255, 236, 170];
        else if (r2 < 40 * 40) c = mix([255, 210, 130], c, Math.trunc(r2 / 40), 40);
      } else {
        const t = y - horizon;
        c = mix([190, 104, 74], [18, 22, 60], t, S - horizon);
        const wave = noise(x >> 3, y, 7) > 150;
        if (Math.abs(dx) < 6 + (t >> 2) && wave) c = mix(c, [255, 220, 150], 2, 3);
      }
      const ridge = horizon - 6 - ((x * 3) >> 3) + ((x * x) >> 8);
      if (x < 56 && y > ridge && y <= horizon + 2) c = [24, 18, 30];
      const o = (y * S + x) * 4;
      [out[o], out[o + 1], out[o + 2], out[o + 3]] = [c[0], c[1], c[2], 255];
    }
  return out;
}

const TEXTURES = { plaster, floor, mosaic, brick, marble, tapestry, atlas };

export { TEXTURES, BAR_COLORS, paintingRgba, rgb15 };
