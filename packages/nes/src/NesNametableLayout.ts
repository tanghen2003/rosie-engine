// NES nametable geometry: 32x30 tiles plus a 64-byte attribute table per 1 KiB page.
// Pure functions; the game decides what to write and when.
import { NTWrite } from './NametableMemory.js';

const NT_COLUMNS = 32;
const NT_ROWS = 30;
const NT_ATTRIBUTE_OFFSET = 960;
const NT_PAGE_SIZE = 1024;
const NT_FIRST_ADDRESS = 0x2000;

/** @deprecated Legacy, kept for existing games; use TileLayer (tile coordinates on the 64x60 plane). */
function nametableBase(page: number): number {
  return NT_FIRST_ADDRESS + (page & 1) * NT_PAGE_SIZE;
}

/** @deprecated Legacy, kept for existing games; use TileLayer.set / TileLayer.addressOf. */
function tileAddress(base: number, tx: number, ty: number): number {
  return base + ty * NT_COLUMNS + tx;
}

// One attribute byte covers a 4x4-tile (32x32 pixel) area.
/** @deprecated Legacy, kept for existing games; use TileLayer.setPalette. */
function attributeAddress(base: number, tx: number, ty: number): number {
  return base + NT_ATTRIBUTE_OFFSET + (ty >> 2) * 8 + (tx >> 2);
}

// Bit shift of the 2-bit palette field for the 2x2-tile quadrant containing (tx, ty).
/** @deprecated Legacy, kept for existing games; use TileLayer.paletteAt. */
function attributeShift(tx: number, ty: number): number {
  return (tx & 2 ? 2 : 0) + (ty & 2 ? 4 : 0);
}

/** @deprecated Legacy, kept for existing games; use TileLayer.paletteAt. */
function attributePalette(attr: number, tx: number, ty: number): number {
  return (attr >> attributeShift(tx, ty)) & 3;
}

/** @deprecated Legacy, kept for existing games; use TileLayer.setPalette. */
function mergeAttribute(old: number, tx: number, ty: number, palette: number): number {
  const shift = attributeShift(tx, ty),
    mask = 3 << shift;
  return (old & ~mask & 0xff) | ((palette & 3) << shift);
}

// Writes for one 32x32 metatile: its attribute byte, then one 4-tile write per tile row.
// tiles is 16 tile ids, row-major. The bottom metatile row (metaRow 7) only has
// two visible tile rows on a 30-row nametable and is clipped accordingly.
/** @deprecated Legacy, kept for existing games; use TileLayer.drawBlock. */
function metatileWrites(
  base: number,
  metaCol: number,
  metaRow: number,
  tiles: ArrayLike<number>,
  attr: number,
): NTWrite[] {
  if (!Number.isInteger(metaCol) || metaCol < 0 || metaCol >= 8) throw new RangeError('metaCol');
  if (!Number.isInteger(metaRow) || metaRow < 0 || metaRow >= 8) throw new RangeError('metaRow');
  if (tiles.length !== 16) throw new RangeError('metatile tiles');
  const writes: NTWrite[] = [
    { address: base + NT_ATTRIBUTE_OFFSET + metaRow * 8 + metaCol, bytes: Uint8Array.of(attr) },
  ];
  const rows = Math.min(4, NT_ROWS - metaRow * 4);
  for (let r = 0; r < rows; r++) {
    const bytes = new Uint8Array(4);
    for (let c = 0; c < 4; c++) bytes[c] = tiles[r * 4 + c]!;
    writes.push({ address: tileAddress(base, metaCol * 4, metaRow * 4 + r), bytes });
  }
  return writes;
}

// Screens visible for a horizontal camera position. The right-hand screen is only
// included when the camera is not aligned and that screen exists.
type ScreenView = { screen: number; x: number; y: number };

function horizontalViews(
  cam: number,
  screenSize: number,
  hasScreen: (screen: number) => boolean,
): ScreenView[] {
  const screen = Math.floor(cam / screenSize),
    x = screen * screenSize - cam;
  const views: ScreenView[] = [{ screen, x, y: 0 }];
  if (x && hasScreen(screen + 1)) views.push({ screen: screen + 1, x: x + screenSize, y: 0 });
  return views;
}

// Column streaming: which unit indices to load when the camera moves.
// Moving forward from unit a to b loads a+ahead .. b-1+ahead (ascending).
// Moving backward loads a-behind .. b+1-behind (descending).
type StreamOptions = { unit: number; ahead: number; behind: number; maxStep: number };

function streamIndices(oldPos: number, newPos: number, options: StreamOptions): number[] {
  const a = Math.floor(oldPos / options.unit),
    b = Math.floor(newPos / options.unit);
  if (Math.abs(b - a) > options.maxStep) throw new RangeError('camera step exceeds stream limit');
  const out: number[] = [];
  if (b > a) for (let i = a; i < b; i++) out.push(i + options.ahead);
  if (b < a) for (let i = a; i > b; i--) out.push(i - options.behind);
  return out;
}

export {
  NT_COLUMNS,
  NT_ROWS,
  NT_ATTRIBUTE_OFFSET,
  NT_PAGE_SIZE,
  NT_FIRST_ADDRESS,
  ScreenView,
  StreamOptions,
  nametableBase,
  tileAddress,
  attributeAddress,
  attributeShift,
  attributePalette,
  mergeAttribute,
  metatileWrites,
  horizontalViews,
  streamIndices,
};
