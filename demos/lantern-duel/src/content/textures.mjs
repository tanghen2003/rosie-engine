// The court's textures, drawn in code as texel indexes and color lists ([r, g, b] for
// index 1 up; 0 is transparent). The presenter turns them into poly textures. `semi` lists
// the indexes drawn semi-transparent. Noise comes from an integer hash, so it is the same
// on every machine. Every pattern here is original.

// 0..255 from a texel position and a seed.
function noise(/** @type {number} */ x, /** @type {number} */ y, seed = 0) {
  let h = Math.imul(x + 374761393 * seed, 668265263) ^ Math.imul(y, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return (h ^ (h >>> 16)) & 255;
}

/** A w x h texture from a function of (x, y) to a color index. */
function draw(
  /** @type {number} */ w,
  /** @type {number} */ h,
  /** @type {(x: number, y: number) => number} */ pick,
  /** @type {number[][]} */ colors,
  /** @type {number[]} */ semi = [],
) {
  const texels = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) texels[y * w + x] = pick(x, y);
  return { w, h, texels, colors, semi };
}

// Squared distance from the middle of a 16 x 16 texture (texel centers).
const d2 = (/** @type {number} */ x, /** @type {number} */ y) =>
  (2 * x - 15) * (2 * x - 15) + (2 * y - 15) * (2 * y - 15);

// Stone flags: four slabs, dark joints, speckles and a worn patch.
const floor = draw(
  64,
  64,
  (x, y) => {
    if ((x & 31) < 2 || (y & 31) < 2) return 1;
    const slab = (x >> 5) + 2 * (y >> 5);
    if (noise(x, y, 7) > 248) return 2;
    if (noise(x >> 3, y >> 3, slab + 3) > 190) return 5;
    return noise(x >> 1, y >> 1, slab) > 150 ? 4 : 3;
  },
  [
    [40, 36, 42],
    [124, 116, 108],
    [92, 86, 86],
    [100, 94, 92],
    [78, 74, 78],
  ],
);

// The court wall: plaster between dark timber posts and beams, with a stain near the floor.
const wall = draw(
  64,
  64,
  (x, y) => {
    if (x < 5 || y < 5) return 1;
    if (x < 6 || y < 6) return 2;
    if (y > 54 && noise(x >> 2, y, 4) > 120) return 5;
    return noise(x >> 1, y >> 1, 9) > 200 ? 4 : 3;
  },
  [
    [40, 24, 20],
    [66, 42, 30],
    [120, 104, 90],
    [108, 94, 82],
    [88, 76, 66],
  ],
);

// Dark wooden boards along the foot of the wall.
const panel = draw(
  64,
  64,
  (x, y) => {
    if ((x & 15) === 0) return 1;
    if (y < 3) return 2;
    return noise(x, y >> 3, 11) > 210 ? 4 : (x >> 4) & 1 ? 3 : 5;
  },
  [
    [22, 14, 12],
    [90, 60, 40],
    [62, 38, 28],
    [80, 52, 36],
    [56, 34, 26],
  ],
);

// A hit spark: a four-pointed star, white in the middle.
const spark = draw(
  16,
  16,
  (x, y) => {
    const dx = Math.abs(2 * x - 15),
      dy = Math.abs(2 * y - 15),
      star = dx * dy;
    if (d2(x, y) < 20) return 1;
    if (star < 12 && dx + dy < 28) return 2;
    if (d2(x, y) < 60) return 3;
    return star < 20 && dx + dy < 22 ? 3 : 0;
  },
  [
    [255, 255, 240],
    [255, 220, 120],
    [200, 110, 40],
  ],
);

// A shot: a bright core, a solid ring, and a semi-transparent halo.
const orb = (/** @type {number[][]} */ colors) =>
  draw(
    16,
    16,
    (x, y) => {
      const r = d2(x, y) + (noise(x, y, 5) >> 4);
      return r < 40 ? 1 : r < 100 ? 2 : r < 170 ? 3 : r < 230 ? 4 : 0;
    },
    colors,
    [3, 4],
  );
const ember = orb([
  [255, 250, 210],
  [255, 170, 60],
  [240, 90, 30],
  [150, 40, 20],
]);
const frost = orb([
  [240, 255, 255],
  [120, 220, 255],
  [60, 140, 230],
  [30, 70, 150],
]);

// A soft round glow, drawn added to the picture (the presenter marks all of it).
const glow = draw(
  16,
  16,
  (x, y) => {
    const r = d2(x, y);
    return r < 30 ? 1 : r < 90 ? 2 : r < 170 ? 3 : r < 225 ? 4 : 0;
  },
  [
    [120, 84, 40],
    [80, 52, 24],
    [48, 30, 14],
    [22, 14, 8],
  ],
);

// A paper lantern: red ribs, a dark cap and tassel.
const lantern = draw(
  16,
  16,
  (x, y) => {
    if (y < 2) return x > 5 && x < 10 ? 1 : 0;
    if (y > 13) return x === 7 || x === 8 ? 1 : 0;
    const half = y < 4 || y > 11 ? 4 : 6;
    if (Math.abs(2 * x - 15) > half * 2) return 0;
    return y % 3 === 0 ? 3 : x > 7 ? 2 : 4;
  },
  [
    [40, 26, 20],
    [214, 70, 40],
    [140, 34, 24],
    [250, 130, 70],
  ],
);

// A portrait, 32 x 32 (the middle 24 x 24 is drawn): a face on the fighter's color.
/** @param {number[][]} colors background, skin, hair, eyes, collar @param {boolean} braid */
const portrait = (colors, braid) =>
  draw(
    32,
    32,
    (x, y) => {
      if (x < 4 || x > 27 || y < 4 || y > 27) return 0;
      const fx = 2 * x - 31,
        fy = 2 * y - 30,
        face = fx * fx + Math.trunc((fy * fy * 6) / 5);
      if (y > 23) return 5;
      if (y > 19 && Math.abs(fx) < 6) return 2;
      if (face < 150 && y > 13 && (x === 13 || x === 18) && y < 16) return 4;
      if (face < 150 && y > 11) return 2;
      if (face < 220 && y < 15) return 3;
      if (braid && x > 21 && x < 25 && y > 12) return 3;
      return 1;
    },
    colors,
  );
const portraits = [
  portrait(
    [
      [120, 60, 30],
      [204, 150, 112],
      [24, 20, 22],
      [20, 16, 16],
      [196, 120, 44],
    ],
    false,
  ),
  portrait(
    [
      [24, 70, 84],
      [222, 180, 150],
      [226, 228, 236],
      [24, 30, 60],
      [40, 132, 136],
    ],
    true,
  ),
];

const TEXTURES = { floor, wall, panel, spark, ember, frost, glow, lantern, portraits };

export { TEXTURES };
