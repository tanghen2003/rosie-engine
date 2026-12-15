// What a background plane is made of: 8 x 8 cells of color numbers, and a map of characters
// (one cell, or 2 x 2 of them) that repeats in both directions. Also the options every
// plane shares, and the checks on all of them.

// 8 x 8 cells, 64 color numbers each, row by row; 0 is transparent. `colors` is how many a
// cell can use: a character's palette number picks a run of 16 colors, or for 256-color
// cells the run of 256 it lies in; 2048-color cells use the whole color memory.
type PlaneCells = { colors: 16 | 256 | 2048; pixels: Uint8Array | Uint16Array };

// width x height characters (made with planeChar), row by row. `size` 8 makes a character
// one cell; 16 makes it four: its cell and the next (top), then the two after (bottom).
// The sides in pixels are powers of two.
type PlaneMap = { width: number; height: number; size: 8 | 16; chars: Uint32Array };

// A picture-wide value, or one per row.
type PerRow = ArrayLike<number>;

// Where something is hidden: 'inside' window 0 or 1, or 'outside' it. With both, 'or' (the
// default) hides where either says so, 'and' where both do.
type PlaneWindowUse = {
  w0?: 'inside' | 'outside';
  w1?: 'inside' | 'outside';
  logic?: 'or' | 'and';
};

// What sprites and planes share.
type PlaneLayer = {
  // 1..7, higher in front; 0 is not shown. Equal ones: see PlaneUnit.
  priority: number;
  // Mixes the layer with what is right behind it: 0 (31 parts to 1) .. 31 (0 to 32).
  mix?: number;
  // Mixes with the line color instead of what is behind.
  lineColor?: boolean;
  // The color offset added to the layer's pixels.
  offset?: 'a' | 'b';
  // Where the layer is hidden, and where it is not mixed.
  window?: PlaneWindowUse;
  mixWindow?: PlaneWindowUse;
};

const CHAR_MAX = 0x7fff,
  CHAR_FLIP_X = 0x40000000,
  CHAR_FLIP_Y = 0x80000000;

// A map entry: the character's first cell, its palette (0..127) and flips.
function planeChar(cell: number, o: { palette?: number; flipX?: boolean; flipY?: boolean } = {}) {
  const palette = whole(o.palette ?? 0, 'palette', 0, 127);
  whole(cell, 'cell', 0, CHAR_MAX);
  return (cell | (palette << 16) | (o.flipX ? CHAR_FLIP_X : 0) | (o.flipY ? CHAR_FLIP_Y : 0)) >>> 0;
}

// v, if it is a whole number from lo to hi.
function whole(v: number, name: string, lo: number, hi: number): number {
  if (!Number.isInteger(v) || v < lo || v > hi)
    throw new RangeError(`plane ${name} ${v}, not a whole number from ${lo} to ${hi}`);
  return v;
}

const pow2 = (v: number) => Number.isInteger(v) && v > 0 && (v & (v - 1)) === 0;

function checkMap(map: PlaneMap, cells: PlaneCells, side: number): void {
  const { width, height, size, chars } = map;
  if (size !== 8 && size !== 16) throw new RangeError(`plane character size ${String(size)}`);
  if (!pow2(width) || !pow2(height) || width * size > side || height * size > side)
    throw new RangeError(`plane map ${width}x${height}: powers of two, at most ${side} pixels`);
  if (chars.length !== width * height)
    throw new RangeError(`plane map ${width}x${height} with ${chars.length} characters`);
  if (![16, 256, 2048].includes(cells.colors) || cells.pixels.length % 64)
    throw new RangeError(`plane cells: ${cells.colors} colors, ${cells.pixels.length} pixels`);
}

function checkLayer(o: PlaneLayer): void {
  whole(o.priority, 'priority', 0, 7);
  if (o.mix !== undefined) whole(o.mix, 'mix', 0, 31);
  if (o.offset !== undefined && o.offset !== 'a' && o.offset !== 'b')
    throw new RangeError(`plane offset ${String(o.offset)}`);
}

function checkPerRow(v: PerRow | undefined, name: string, count: number): void {
  if (v && v.length !== count) throw new RangeError(`plane ${name}: ${v.length} of ${count}`);
}

export {
  planeChar,
  whole,
  checkMap,
  checkLayer,
  checkPerRow,
  PlaneCells,
  PlaneMap,
  PlaneLayer,
  PlaneWindowUse,
  PerRow,
  CHAR_MAX,
  CHAR_FLIP_X,
  CHAR_FLIP_Y,
};
