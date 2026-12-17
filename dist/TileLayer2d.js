import { sprite } from './Draw2d.js';
const TILE2D_FLIP_X = 0x4000, TILE2D_FLIP_Y = 0x8000, TILE2D_INDEX = 0x3fff;
class TileLayer2d {
    constructor(atlas, tileSize, columns, rows, o = {}) {
        this.atlas = atlas;
        this.tileSize = tileSize;
        this.columns = columns;
        this.rows = rows;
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
    get tileCount() {
        return this.perRow * Math.floor(this.atlas.h / this.tileSize);
    }
    set(column, row, cell) {
        if (column < 0 || row < 0 || column >= this.columns || row >= this.rows)
            throw new RangeError(`cell ${column},${row} is off the map`);
        if ((cell & TILE2D_INDEX) >= this.tileCount)
            throw new RangeError(`tile ${cell & TILE2D_INDEX}: the atlas has ${this.tileCount}`);
        this.cells[row * this.columns + column] = cell;
    }
    // The cell at (column, row); 0 (empty) off the map.
    get(column, row) {
        if (column < 0 || row < 0 || column >= this.columns || row >= this.rows)
            return 0;
        return this.cells[row * this.columns + column];
    }
    // Draws the map with its pixel (scrollX, scrollY) at the clip rectangle's top-left
    // corner, over the clip rectangle. Returns the number of tiles drawn.
    draw(fb, scrollX, scrollY) {
        const t = this.tileSize, ox = fb.cx0 - mod(scrollX, t), oy = fb.cy0 - mod(scrollY, t), c0 = Math.floor(scrollX / t), r0 = Math.floor(scrollY / t);
        let n = 0;
        for (let y = oy, r = r0; y < fb.cy1; y += t, r++)
            for (let x = ox, c = c0; x < fb.cx1; x += t, c++)
                n += this.drawCell(fb, c, r, x, y);
        return n;
    }
    // Draws map cell (c, r), wrapped or not, at (x, y): 1 if a tile was drawn.
    drawCell(fb, c, r, x, y) {
        if (!this.wrap && (c < 0 || r < 0 || c >= this.columns || r >= this.rows))
            return 0;
        const cell = this.get(mod(c, this.columns), mod(r, this.rows)), i = cell & TILE2D_INDEX;
        if (!i)
            return 0;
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
const mod = (a, n) => ((a % n) + n) % n;
export { TileLayer2d, TILE2D_FLIP_X, TILE2D_FLIP_Y, TILE2D_INDEX };
