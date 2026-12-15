// Scroll planes: a map moved, and for planes 0 and 1 also scaled, shifted line by line and
// column by column. One line at a time is written as ready RGBA colors, 0 where the plane
// is transparent.
import {
  CHAR_FLIP_X,
  CHAR_FLIP_Y,
  CHAR_MAX,
  PerRow,
  PlaneCells,
  PlaneLayer,
  PlaneMap,
  checkLayer,
  checkMap,
  checkPerRow,
  whole,
} from './PlaneTypes.js';

type ScrollOptions = PlaneLayer & {
  map: PlaneMap;
  cells: PlaneCells;
  // The map's pixel at the picture's top left.
  scrollX?: number;
  scrollY?: number;
  // The rest is for planes 0 and 1. Map pixels per picture pixel in 8.8: 256 is full size,
  // 512 half size, 128 double.
  stepX?: number;
  stepY?: number;
  // Added to scrollX and scrollY on each row, and a stepX for each row.
  lineX?: PerRow;
  lineY?: PerRow;
  lineStepX?: PerRow;
  // Added to scrollY in each column of 8 pixels.
  columnY?: PerRow;
};

const SCROLL_SIDE = 2048;
const SCROLL_MAX = 1 << 20;
// Down to a quarter of the size.
const STEP_MAX = 1024;

// Throws unless the options are right for scroll plane `index` on a width x height picture.
function checkScroll(index: number, o: ScrollOptions, width: number, height: number): void {
  checkLayer(o);
  checkMap(o.map, o.cells, SCROLL_SIDE);
  whole(o.scrollX ?? 0, 'scrollX', -SCROLL_MAX, SCROLL_MAX);
  whole(o.scrollY ?? 0, 'scrollY', -SCROLL_MAX, SCROLL_MAX);
  whole(o.stepX ?? 256, 'stepX', 1, STEP_MAX);
  whole(o.stepY ?? 256, 'stepY', 1, STEP_MAX);
  checkPerRow(o.lineX, 'lineX', height);
  checkPerRow(o.lineY, 'lineY', height);
  checkPerRow(o.lineStepX, 'lineStepX', height);
  checkPerRow(o.columnY, 'columnY', Math.ceil(width / 8));
  if (index < 2) return;
  if (o.cells.colors === 2048) throw new RangeError(`scroll plane ${index} has 256 colors at most`);
  const extra = (['stepX', 'stepY', 'lineX', 'lineY', 'lineStepX', 'columnY'] as const).find(
    (k) => o[k] !== undefined,
  );
  if (extra) throw new RangeError(`scroll plane ${index} has no ${extra}: only 0 and 1 do`);
}

// The first pixel of the cell row that shows map pixel (x, y) of character `ch`.
function cellRow(ch: number, size: number, x: number, y: number): number {
  const fy = ch & CHAR_FLIP_Y ? 7 : 0;
  let cell = ch & CHAR_MAX;
  if (size === 16) {
    const right = ((x >> 3) & 1) ^ (ch & CHAR_FLIP_X ? 1 : 0),
      below = ((y >> 3) & 1) ^ (fy ? 1 : 0);
    cell += below * 2 + right;
  }
  return cell * 64 + ((y & 7) ^ fy) * 8;
}

// The first color of a character's palette.
const paletteBase = (ch: number, colors: number) => (ch >> 12) & 0x7f0 & ~(colors - 1);

// The color of map pixel (x, y), already within the map; 0 is transparent.
function mapPixel(map: PlaneMap, cells: PlaneCells, lut: Int32Array, x: number, y: number): number {
  const shift = map.size === 16 ? 4 : 3;
  const ch = map.chars[(y >> shift) * map.width + (x >> shift)]!;
  const fx = ch & CHAR_FLIP_X ? 7 : 0;
  const c = cells.pixels[cellRow(ch, map.size, x, y) + ((x & 7) ^ fx)]!;
  return lut[(paletteBase(ch, cells.colors) + c) & 2047]! & (-c >> 31);
}

// Writes row y of the plane. `lut` is the color memory as RGBA.
function scrollLine(o: ScrollOptions, y: number, lut: Int32Array, out: Int32Array): void {
  const step = o.lineStepX?.[y] ?? o.stepX ?? 256,
    sx = (o.scrollX ?? 0) + (o.lineX?.[y] ?? 0),
    sy = (o.scrollY ?? 0) + (o.lineY?.[y] ?? 0) + ((y * (o.stepY ?? 256)) >> 8);
  if (step === 256 && !o.columnY) return cellLine(o, sx, sy, lut, out);
  const { map, cells, columnY } = o;
  const wx = map.width * map.size - 1,
    wy = map.height * map.size - 1;
  for (let x = 0; x < out.length; x++) {
    const my = sy + (columnY ? columnY[x >> 3]! : 0);
    out[x] = mapPixel(map, cells, lut, (sx + ((x * step) >> 8)) & wx, my & wy);
  }
}

// A full-size row: each character is looked up once for the cell's whole run of pixels.
function cellLine(
  o: ScrollOptions,
  sx: number,
  sy: number,
  lut: Int32Array,
  out: Int32Array,
): void {
  const { map, cells } = o,
    { pixels, colors } = cells;
  const shift = map.size === 16 ? 4 : 3,
    wx = map.width * map.size - 1,
    y = sy & (map.height * map.size - 1),
    row = (y >> shift) * map.width;
  for (let x = 0; x < out.length;) {
    const mx = (sx + x) & wx,
      ch = map.chars[row + (mx >> shift)]!,
      first = cellRow(ch, map.size, mx, y),
      base = paletteBase(ch, colors),
      fx = ch & CHAR_FLIP_X ? 7 : 0;
    const end = Math.min(out.length, x + 8 - (mx & 7));
    for (let k = mx & 7; x < end; k++, x++) {
      const c = pixels[first + (k ^ fx)]!;
      // All bits for a color, none for 0.
      out[x] = lut[(base + c) & 2047]! & (-c >> 31);
    }
  }
}

export { ScrollOptions, checkScroll, scrollLine, mapPixel };
