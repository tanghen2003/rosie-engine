// @ts-check
// The harbour's textures, drawn in code: 64x64 texels, each a 4-bit index into a 16-color
// table (index 0 is transparent). Colors are night tones; the renderer lights them.
// Every pattern here is original. Noise comes from an integer hash, so it is the same on
// every machine.

const SIZE = 64;
const SHIFT = 6;

const rgb15 = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) =>
  (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10);

// 0..255 from texel position and a seed.
function noise(/** @type {number} */ x, /** @type {number} */ y, seed = 0) {
  let h = Math.imul(x + 374761393 * seed, 668265263) ^ Math.imul(y, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return (h ^ (h >>> 16)) & 255;
}

/**
 * A texture from a function of (x, y) → color index, and its color table.
 * @param {(x: number, y: number) => number} pick @param {number[][]} colors [r, g, b] for 1..
 */
function texture(pick, colors) {
  const texels = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) texels[y * SIZE + x] = pick(x, y);
  return { w: SIZE, h: SIZE, shift: SHIFT, texels, clut: table(colors) };
}

const table = (/** @type {number[][]} */ colors) => {
  const clut = new Uint16Array(16);
  colors.forEach(([r, g, b], i) => (clut[i + 1] = rgb15(r, g, b) || 1));
  return clut;
};

// Concrete slabs: speckled grey, a joint along two edges.
const concrete = texture(
  (x, y) =>
    x < 2 || y < 2 ? 1 : noise(x, y, 1) > 236 ? 2 : noise(x >> 2, y >> 2, 2) > 160 ? 4 : 3,
  [
    [58, 62, 70],
    [92, 96, 104],
    [120, 124, 130],
    [108, 112, 118],
  ],
);

// Dock boards across the cell, 8 texels each, dark gaps, grain and a nail row.
const planks = texture(
  (x, y) => {
    const board = y >> 3,
      yy = y & 7,
      xs = (x + board * 23) & 63;
    if (yy === 7) return 1;
    if ((xs === 4 || xs === 36) && (yy === 2 || yy === 5)) return 5;
    return noise(xs >> 3, yy + board * 8, 3) > 200 ? 2 : noise(board, xs >> 4, 4) > 128 ? 3 : 4;
  },
  [
    [30, 22, 18],
    [88, 64, 44],
    [116, 86, 58],
    [104, 76, 52],
    [150, 150, 150],
  ],
);

// Corrugated wall: vertical ribs, a dark kick plate along the bottom and rust streaks.
const wall = texture(
  (x, y) => {
    if (y > 56) return 1;
    const rib = x & 7;
    if (noise(x, 0, 5) > 230 && noise(x, y >> 3, 6) > 90) return 5;
    return rib < 2 ? 2 : rib < 5 ? 3 : 4;
  },
  [
    [40, 44, 52],
    [70, 80, 96],
    [104, 114, 128],
    [86, 96, 112],
    [112, 70, 48],
  ],
);

// Container side: deep ribs, a top and bottom rail. One pattern, three paint tables.
const containerTexels = texture(
  (x, y) => {
    if (y < 3 || y > 60) return 1;
    const rib = x % 6;
    return noise(x, y, 7) > 248 ? 5 : rib < 2 ? 2 : rib < 4 ? 3 : 4;
  },
  [[0, 0, 0]],
).texels;
const paint = (/** @type {number[]} */ [r, g, b]) =>
  table([
    [r >> 2, g >> 2, b >> 2],
    [(r * 3) >> 2, (g * 3) >> 2, (b * 3) >> 2],
    [r, g, b],
    [(r * 7) >> 3, (g * 7) >> 3, (b * 7) >> 3],
    [140, 96, 64],
  ]);
const containers = [
  [176, 64, 48],
  [48, 96, 168],
  [64, 136, 88],
].map((c) => ({ w: SIZE, h: SIZE, shift: SHIFT, texels: containerTexels, clut: paint(c) }));

// Container roof: ribs across, a little rust.
const containerTop = texture(
  (x, y) => (noise(x >> 1, y >> 1, 8) > 244 ? 4 : (y & 15) < 3 ? 1 : (y & 15) < 9 ? 2 : 3),
  [
    [70, 72, 78],
    [104, 106, 112],
    [92, 94, 100],
    [120, 80, 56],
  ],
);

// Crate: a frame of boards with a diagonal brace (the spike's crate, retuned for night).
const crate = texture(
  (x, y) => {
    const border = x < 5 || y < 5 || x >= 59 || y >= 59;
    const brace = Math.abs(x - y) < 4;
    if (border || brace) return noise(x, y, 9) > 220 ? 2 : 1;
    return (y >> 3) & 1 ? 3 : 4;
  },
  [
    [122, 90, 54],
    [92, 66, 40],
    [100, 72, 42],
    [88, 62, 36],
  ],
);

// The exit gate's floor: concrete with yellow and black stripes along the far edge.
const exit = texture(
  (x, y) => (y < 14 ? (((x + y) >> 3) & 1 ? 1 : 2) : noise(x, y, 1) > 236 ? 4 : 3),
  [
    [210, 170, 40],
    [24, 24, 28],
    [108, 112, 118],
    [120, 124, 130],
  ],
);

const TEXTURES = { concrete, planks, wall, containers, containerTop, crate, exit };

export { TEXTURES, noise };
