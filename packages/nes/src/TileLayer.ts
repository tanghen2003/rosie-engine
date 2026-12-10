// Tile-coordinate access to the background of a VirtualPpu.
//
// The four logical nametables form one 64x60-tile plane, the same plane the scroll
// addresses (512x480 pixels):
//
//   tiles  x 0-31  x 32-63
//   y 0-29    0       1        ← logical nametable
//   y 30-59   2       3
//
// A PPU wider than 432 has a 1024x480 plane: 128x60 tiles, tables 4 5 / 6 7 to the right
// of 0 1 / 2 3 (see VirtualPpu); `columns` says which.
//
// Coordinates wrap, so a world row or column can be written at its position modulo the
// plane (negative values included) without the game computing nametable addresses. With
// mirroring, two logical nametables share memory: writing one shows in the other, as on
// hardware.
//
// Palettes: one 2-bit palette per 2x2-tile quadrant, stored in the attribute tables.
// `setPalette` and `fillPalette` take tile coordinates and do the bit packing. Each
// nametable's last attribute row has a bottom half with no tiles (rows 30-31); it follows
// the half above it, so a filled table gets whole attribute bytes (e.g. 0xAA for palette 2).
//
// Everything is written through VirtualPpu.writeTable (the same memory and revisions as
// VirtualPpu.write, for all eight tables), so snapshots and hashes see exactly what direct
// writes would produce. VirtualPpu.write stays available for raw data.
import { VirtualPpu } from './VirtualPpu.js';

const TILE_COLUMNS = 64;
const TILE_ROWS = 60;
const TABLE_COLUMNS = 32;
const TABLE_ROWS = 30;
const ATTRIBUTE_OFFSET = 960;

const wrapIndex = (v: number, size: number) => ((Math.trunc(v) % size) + size) % size;

function checkTile(tile: number): void {
  if (!Number.isInteger(tile) || tile < 0 || tile > 255) throw new RangeError(`tile ${tile}`);
}
function checkPalette(palette: number): void {
  if (!Number.isInteger(palette) || palette < 0 || palette > 3)
    throw new RangeError(`palette ${palette}`);
}
function checkSize(n: number, what: string): void {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`${what} ${n}`);
}

type TileCell = { table: number; offset: number };

class TileLayer {
  // Plane size in tiles: 64x60, or 128x60 with a 1024-wide plane.
  readonly columns: number;
  readonly rows = TILE_ROWS;
  constructor(readonly ppu: VirtualPpu) {
    this.columns = ppu.planeWidth / 8;
  }

  // Nametable and byte offset of the tile at plane coordinates (x, y), wrapped.
  private cell(x: number, y: number): TileCell {
    const px = wrapIndex(x, this.columns),
      py = wrapIndex(y, TILE_ROWS);
    return {
      table: this.ppu.tableAt(px, py),
      offset: (py % TABLE_ROWS) * TABLE_COLUMNS + (px % TABLE_COLUMNS),
    };
  }

  // The logical PPU address (0x2000-0x2FBF) of the tile at plane coordinates (x, y). Tiles
  // in tables 4-7 (the right half of a 1024-wide plane) have none and throw.
  addressOf(x: number, y: number): number {
    const { table, offset } = this.cell(x, y);
    if (table > 3) throw new RangeError(`tile (${x}, ${y}) is in nametable ${table}: no address`);
    return 0x2000 + table * 1024 + offset;
  }

  get(x: number, y: number): number {
    const { table, offset } = this.cell(x, y);
    return this.ppu.readTable(table, offset);
  }

  set(x: number, y: number, tile: number): void {
    checkTile(tile);
    const { table, offset } = this.cell(x, y);
    this.ppu.writeTable(table, offset, tile);
  }

  // Tiles left to right from (x, y), wrapping across nametables and around the plane.
  setRow(x: number, y: number, tiles: ArrayLike<number>): void {
    for (let i = 0; i < tiles.length; i++) checkTile(tiles[i]!);
    let i = 0;
    while (i < tiles.length) {
      const px = wrapIndex(x + i, this.columns);
      // One write per run that stays inside one nametable row.
      const run = Math.min(tiles.length - i, TABLE_COLUMNS - (px % TABLE_COLUMNS));
      const { table, offset } = this.cell(px, y);
      this.ppu.writeTable(table, offset, slice(tiles, i, run));
      i += run;
    }
  }

  // Tiles top to bottom from (x, y), wrapping across nametables and around the plane.
  setColumn(x: number, y: number, tiles: ArrayLike<number>): void {
    for (let i = 0; i < tiles.length; i++) checkTile(tiles[i]!);
    let i = 0;
    while (i < tiles.length) {
      const py = wrapIndex(y + i, TILE_ROWS);
      const run = Math.min(tiles.length - i, TABLE_ROWS - (py % TABLE_ROWS));
      const { table, offset } = this.cell(x, py);
      this.ppu.writeTable(table, offset, slice(tiles, i, run), 32);
      i += run;
    }
  }

  // A rectangle of `width` x `height` tiles, all the same tile.
  fill(x: number, y: number, width: number, height: number, tile: number): void {
    checkSize(width, 'width');
    checkSize(height, 'height');
    checkTile(tile);
    const row = new Array<number>(width).fill(tile);
    for (let r = 0; r < height; r++) this.setRow(x, y + r, row);
  }

  // A map given as rows of tile ids (rows may differ in length), top-left at (x, y).
  drawMap(x: number, y: number, rows: ReadonlyArray<ArrayLike<number>>): void {
    for (let r = 0; r < rows.length; r++) this.setRow(x, y + r, rows[r]!);
  }

  // A metatile: a block of tiles (rows, top-left at (x, y)) with its palette. `palette` is
  // one palette for the whole block, or one per 2x2 quadrant (rows of quadrants), the way
  // original metatile data stores an attribute byte for a 4x4-tile block.
  drawBlock(
    x: number,
    y: number,
    tiles: ReadonlyArray<ArrayLike<number>>,
    palette?: number | ReadonlyArray<ReadonlyArray<number>>,
  ): void {
    this.drawMap(x, y, tiles);
    if (palette === undefined) return;
    const width = Math.max(0, ...tiles.map((r) => r.length));
    if (typeof palette === 'number') return this.fillPalette(x, y, width, tiles.length, palette);
    palette.forEach((row, qy) =>
      row.forEach((p, qx) => this.fillPalette(x + qx * 2, y + qy * 2, 2, 2, p)),
    );
  }

  // The palette (0-3) of the quadrant holding tile (x, y).
  paletteAt(x: number, y: number): number {
    const c = this.cell(x, y);
    const { offset, shift } = attributeCell(c.offset);
    return (this.ppu.readTable(c.table, offset) >> shift) & 3;
  }

  // Sets the palette of the 2x2-tile quadrant holding tile (x, y).
  setPalette(x: number, y: number, palette: number): void {
    checkPalette(palette);
    this.writeQuadrant(this.cell(x, y), palette);
  }

  // Sets the palette of every quadrant that has a tile in the rectangle.
  fillPalette(x: number, y: number, width: number, height: number, palette: number): void {
    checkSize(width, 'width');
    checkSize(height, 'height');
    checkPalette(palette);
    // Quadrants are 2x2 and aligned, so visiting every other tile from the aligned corner
    // reaches each quadrant once.
    const x0 = Math.floor(x / 2) * 2,
      y0 = Math.floor(y / 2) * 2;
    for (let qy = y0; qy < y + height; qy += 2)
      for (let qx = x0; qx < x + width; qx += 2) this.writeQuadrant(this.cell(qx, qy), palette);
  }

  private writeQuadrant(tile: TileCell, palette: number): void {
    const { offset, shift, lastRow } = attributeCell(tile.offset);
    let mask = 3 << shift,
      bits = palette << shift;
    // The bottom half of a table's last attribute row has no tiles: keep it equal to the top.
    if (lastRow) {
      mask |= 3 << (shift + 4);
      bits |= palette << (shift + 4);
    }
    const old = this.ppu.readTable(tile.table, offset);
    const value = (old & ~mask) | bits;
    if (value !== old) this.ppu.writeTable(tile.table, offset, value);
  }
}

// Attribute byte (offset in the same table) and bit shift for a tile's byte offset.
function attributeCell(tileOffset: number): { offset: number; shift: number; lastRow: boolean } {
  const tx = tileOffset % TABLE_COLUMNS,
    ty = Math.floor(tileOffset / TABLE_COLUMNS);
  return {
    offset: ATTRIBUTE_OFFSET + (ty >> 2) * 8 + (tx >> 2),
    shift: (tx & 2 ? 2 : 0) + (ty & 2 ? 4 : 0),
    lastRow: ty >= 28,
  };
}

function slice(tiles: ArrayLike<number>, start: number, length: number): number[] {
  return Array.from({ length }, (_, i) => tiles[start + i]!);
}

export { TileLayer, TILE_COLUMNS, TILE_ROWS };
