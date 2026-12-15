// The planes' settings as plain data for a snapshot: map and cell arrays by their names in
// the ArrayBook, everything else copied.
import { ArrayBook, BookArray, SavedArray } from './ArrayBook.js';
import { ColorOffset } from './PlaneMix.js';
import { PerRow, PlaneCells, PlaneMap } from './PlaneTypes.js';
import { RotationOptions } from './PlaneRotation.js';
import { ScrollOptions } from './PlaneScroll.js';
import { SpriteOptions } from './PlaneSprites.js';
import { PlaneWindow } from './PlaneWindow.js';

// A plane's options with names in place of the two arrays.
type Named<T extends { map: PlaneMap; cells: PlaneCells }> = Omit<T, 'map' | 'cells'> & {
  map: Omit<PlaneMap, 'chars'> & { chars: string };
  cells: Omit<PlaneCells, 'pixels'> & { pixels: string };
};

type PlaneSnapshot = {
  width: number;
  height: number;
  colors: string;
  back: number | PerRow;
  backOffset: 'a' | 'b' | null;
  lineColor: number | PerRow;
  add: boolean;
  scrolls: (Named<ScrollOptions> | null)[];
  rotations: (Named<RotationOptions> | null)[];
  windows: (PlaneWindow | null)[];
  offsets: Record<'a' | 'b', ColorOffset>;
  sprites: SpriteOptions;
  arrays: SavedArray[];
};

// A copy with number arrays in place of typed ones.
function plain<T>(v: T): T {
  if (typeof v !== 'object' || v === null) return v;
  if (Array.isArray(v)) return v.map(plain) as T;
  if (ArrayBuffer.isView(v)) return Array.from(v as unknown as ArrayLike<number>) as T;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) as T;
}

function namePlane<T extends { map: PlaneMap; cells: PlaneCells }>(
  o: T,
  book: ArrayBook,
): Named<T> {
  const { map, cells, ...rest } = o;
  const { width, height, size, chars } = map;
  return {
    ...plain(rest),
    map: { width, height, size, chars: book.add(chars) },
    cells: { colors: cells.colors, pixels: book.add(cells.pixels) },
  };
}

function findPlane<T extends { map: PlaneMap; cells: PlaneCells }>(
  n: Named<T>,
  book: ArrayBook,
): T {
  const { map, cells, ...rest } = n;
  const chars = book.get(map.chars),
    pixels = book.get(cells.pixels);
  if (!(chars instanceof Uint32Array) || pixels instanceof Uint32Array)
    throw new RangeError('quad snapshot plane arrays');
  return { ...rest, map: { ...map, chars }, cells: { ...cells, pixels } } as unknown as T;
}

// The arrays a list of planes reads.
function planeArrays(planes: readonly ({ map: PlaneMap; cells: PlaneCells } | null)[]) {
  return planes.flatMap((o): BookArray[] => (o ? [o.map.chars, o.cells.pixels] : []));
}

export { PlaneSnapshot, Named, plain, namePlane, findPlane, planeArrays };
