// The title's Mode 7 plane: a 1024x1024 sea with islands, made by code (integer hash
// noise), 8bpp tiles with colors 1..39 so sprite palettes (CGRAM 128+) stay free.
type Rgb = readonly [number, number, number];

const MODE7_COLORS: Rgb[] = [[0, 0, 0]];
function ramp(from: Rgb, to: Rgb, n: number): number {
  const first = MODE7_COLORS.length;
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1);
    MODE7_COLORS.push(
      [0, 1, 2].map(
        (k) => Math.round((from[k]! + (to[k]! - from[k]!) * t) / 8) * 8,
      ) as unknown as Rgb,
    );
  }
  return first;
}
const DEEP = ramp([8, 32, 88], [40, 104, 176], 8);
const SHALLOW = ramp([40, 128, 168], [104, 200, 208], 6);
const SAND = ramp([200, 168, 104], [248, 232, 168], 5);
const GRASS = ramp([40, 104, 48], [120, 184, 72], 6);
const FOREST = ramp([16, 56, 32], [48, 112, 48], 5);

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x * 374761393 + y * 668265263 + seed * 2246822519, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) & 0xffff;
}
// Smooth value noise on a grid of `cell` tiles, 0..65535.
function noise(x: number, y: number, cell: number, seed: number): number {
  const gx = Math.floor(x / cell),
    gy = Math.floor(y / cell);
  const fx = x - gx * cell,
    fy = y - gy * cell;
  const at = (i: number, j: number) =>
    hash((gx + i) & (128 / cell - 1), (gy + j) & (128 / cell - 1), seed);
  const top = at(0, 0) * (cell - fx) + at(1, 0) * fx,
    bottom = at(0, 1) * (cell - fx) + at(1, 1) * fx;
  return Math.floor((top * (cell - fy) + bottom * fy) / (cell * cell));
}

// Tile kinds: several variants each so the sea does not look gridded.
const KINDS = ['deep', 'shallow', 'sand', 'grass', 'forest'] as const;
const VARIANTS = 6;
function tilePixels(kind: (typeof KINDS)[number], v: number): number[] {
  const px: number[] = [];
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const n = hash(x + v * 8, y, KINDS.indexOf(kind) + 7) & 15;
      let c: number;
      switch (kind) {
        case 'deep':
          // Gentle swells: a lighter diagonal band in half the variants.
          c = DEEP + 3 + (n > 11 ? 1 : 0) + (v & 1 && (x + y + v) % 8 < 2 ? 2 : 0);
          break;
        case 'shallow':
          c = SHALLOW + 1 + (n & 3) + ((x * 3 + y + v) % 9 === 0 ? 1 : 0);
          break;
        case 'sand':
          c = SAND + 1 + (n & 3) - (n === 0 ? 1 : 0);
          break;
        case 'grass':
          c = GRASS + 1 + (n & 3) + (n > 13 ? 1 : 0);
          break;
        default:
          c = FOREST + ((x + y) & 1 ? 1 : 2) + (n & 1) + (n > 12 ? 1 : 0);
      }
      px.push(c);
    }
  return px;
}
const MODE7_PIXELS: number[] = [...new Array<number>(64).fill(DEEP)];
const tileOf: Record<string, number> = {};
for (const k of KINDS)
  for (let v = 0; v < VARIANTS; v++) {
    tileOf[`${k}${v}`] = MODE7_PIXELS.length / 64;
    MODE7_PIXELS.push(...tilePixels(k, v));
  }

const MODE7_MAP: number[] = [];
for (let y = 0; y < 128; y++)
  for (let x = 0; x < 128; x++) {
    const h = (noise(x, y, 32, 1) * 5 + noise(x, y, 16, 2) * 3 + noise(x, y, 8, 3) * 2) / 10;
    const kind =
      h > 40500
        ? 'forest'
        : h > 37000
          ? 'grass'
          : h > 35000
            ? 'sand'
            : h > 32000
              ? 'shallow'
              : 'deep';
    MODE7_MAP.push(tileOf[`${kind}${hash(x, y, 9) % VARIANTS}`]!);
  }

export { MODE7_COLORS, MODE7_MAP, MODE7_PIXELS };
