// A tile background for 32-bit era 2D: the consoles had no tilemap hardware, so a game drew
// its backgrounds as one small sprite per tile. TileLayer2d does that for a map of tile
// numbers over a tile atlas, scrolled by whole pixels: only the tiles on the picture are
// drawn, each a `sprite` call, so the hardware check counts every one.
// - The atlas is a texture of square tiles (8, 16, ... pixels) laid out in rows; tile n is
//   the n-th, left to right then top to bottom.
// - A map cell holds a tile number in its low 14 bits, TILE2D_FLIP_X and TILE2D_FLIP_Y in
//   the top two; tile 0 is empty and not drawn.
// - The map repeats past its edges (wrap, the default) or is empty there.
import { Framebuffer15 } from './Framebuffer15.js';
import { PolyTexture, SemiMode } from './PolyTypes.js';
import { sprite } from './Draw2d.js';

const TILE2D_FLIP_X = 0x4000,
  TILE2D_FLIP_Y = 0x8000,
  TILE2D_INDEX = 0x3fff;

type TileLayer2dOptions = {
  wrap?: boolean; // default true
  semi?: SemiMode; // mixes the texels marked semi-transparent
};

class TileLayer2d {
  readonly cells: Uint16Array;
  wrap: boolean;
  semi: SemiMode | undefined;
  private readonly perRow: number;

  constructor(
    readonly atlas: PolyTexture,
    readonly tileSize: number,
    readonly columns: number,
    readonly rows: number,
    o: TileLayer2dOptions = {},
  ) {
    if (!Number.isInteger(tileSize) || tileSize < 1 || tileSize > atlas.w || tileSize > atlas.h)
      throw new RangeError(`tile size ${tileSize}`);
    if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 1 || rows < 1)
      throw new RangeError(`tile map ${columns}x${rows}`);
    this.cells = new Uint16Array(columns * rows);
    this.perRow = Math.floor(atlas.w / tileSize);
    this.wrap = o.wrap ?? true;
    this.semi = o.semi;
  }

  // The number of tiles in the atlas.
  get tileCount(): number {
    return this.perRow * Math.floor(this.atlas.h / this.tileSize);
  }

  set(column: number, row: number, cell: number): void {
    if (column < 0 || row < 0 || column >= this.columns || row >= this.rows)
      throw new RangeError(`cell ${column},${row} is off the map`);
    if ((cell & TILE2D_INDEX) >= this.tileCount)
      throw new RangeError(`tile ${cell & TILE2D_INDEX}: the atlas has ${this.tileCount}`);
    this.cells[row * this.columns + column] = cell;
  }

  // The cell at (column, row); 0 (empty) off the map.
  get(column: number, row: number): number {
    if (column < 0 || row < 0 || column >= this.columns || row >= this.rows) return 0;
    return this.cells[row * this.columns + column]!;
  }

  // Draws the map with its pixel (scrollX, scrollY) at the clip rectangle's top-left
  // corner, over the clip rectangle. Returns the number of tiles drawn.
  draw(fb: Framebuffer15, scrollX: number, scrollY: number): number {
    const t = this.tileSize,
      ox = fb.cx0 - mod(scrollX, t),
      oy = fb.cy0 - mod(scrollY, t),
      c0 = Math.floor(scrollX / t),
      r0 = Math.floor(scrollY / t);
    let n = 0;
    for (let y = oy, r = r0; y < fb.cy1; y += t, r++)
      for (let x = ox, c = c0; x < fb.cx1; x += t, c++) n += this.drawCell(fb, c, r, x, y);
    return n;
  }

  // Draws map cell (c, r), wrapped or not, at (x, y): 1 if a tile was drawn.
  private drawCell(fb: Framebuffer15, c: number, r: number, x: number, y: number): number {
    if (!this.wrap && (c < 0 || r < 0 || c >= this.columns || r >= this.rows)) return 0;
    const cell = this.get(mod(c, this.columns), mod(r, this.rows)),
      i = cell & TILE2D_INDEX;
    if (!i) return 0;
    const t = this.tileSize;
    sprite(fb, this.atlas, x, y, {
      u: (i % this.perRow) * t,
      v: Math.floor(i / this.perRow) * t,
      w: t,
      h: t,
      flipX: !!(cell & TILE2D_FLIP_X),
      flipY: !!(cell & TILE2D_FLIP_Y),
      ...(this.semi ? { semi: this.semi } : {}),
    });
    return 1;
  }
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

export { TileLayer2d, TileLayer2dOptions, TILE2D_FLIP_X, TILE2D_FLIP_Y, TILE2D_INDEX };
