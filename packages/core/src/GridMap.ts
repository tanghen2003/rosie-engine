// A map of square cells, for games laid out on a grid (rooms, yards, mazes). Positions are
// integers in any fine unit; a cell is 1 << cellShift of them. The game says what a cell
// is (any value) and, per question, which cells count: solid for movement, blocking for
// sight. Outside the map the callbacks get null.
// - slide: moves a square footprint, per axis, stopping flush against solid cells (for
//   other shapes and long moves, see moveBox in TileMove);
// - lineClear: whether a straight line passes no blocking cell (sampled along the line);
// - rayLength: how far a ray goes before a blocking cell.
import { fixedVector } from './DeterministicMath.js';

type CellTest<T> = (cell: T | null) => boolean;
type Body = { x: number; y: number };

class GridMap<T> {
  constructor(
    readonly cols: number,
    readonly rows: number,
    readonly cells: readonly T[],
    readonly cellShift: number,
  ) {
    if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1)
      throw new RangeError(`grid ${cols}x${rows}`);
    if (cells.length !== cols * rows)
      throw new RangeError(`grid ${cols}x${rows} has ${cells.length} cells`);
    if (!Number.isInteger(cellShift) || cellShift < 0 || cellShift > 20)
      throw new RangeError(`cellShift ${cellShift}`);
  }

  // A grid from rows of characters, each looked up in `legend`.
  static fromRows<T>(
    rows: readonly string[],
    legend: Readonly<Record<string, T>>,
    cellShift: number,
  ): GridMap<T> {
    const cols = rows[0]?.length ?? 0;
    const cells: T[] = [];
    rows.forEach((line, row) => {
      if (line.length !== cols)
        throw new RangeError(`map row ${row} is ${line.length} wide, not ${cols}`);
      for (const ch of line) {
        const cell = legend[ch];
        if (cell === undefined) throw new RangeError(`map row ${row}: unknown cell '${ch}'`);
        cells.push(cell);
      }
    });
    return new GridMap(cols, rows.length, cells, cellShift);
  }

  cellAt(col: number, row: number): T | null {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return null;
    return this.cells[row * this.cols + col]!;
  }

  // The cell under a point.
  cellUnder(x: number, y: number): T | null {
    return this.cellAt(x >> this.cellShift, y >> this.cellShift);
  }

  // The first cell, row by row, for which test holds.
  find(test: (cell: T, col: number, row: number) => boolean): { col: number; row: number } | null {
    for (let i = 0; i < this.cells.length; i++) {
      const col = i % this.cols,
        row = Math.trunc(i / this.cols);
      if (test(this.cells[i]!, col, row)) return { col, row };
    }
    return null;
  }

  // The column (alongX) or row of a solid cell that the leading edge `lead` would enter
  // across from..to, or null. (Not -1: the row above the map is -1, and it is solid.)
  private blockedAt(
    lead: number,
    from: number,
    to: number,
    alongX: boolean,
    solid: CellTest<T>,
  ): number | null {
    const s = this.cellShift,
      c = lead >> s;
    for (let k = from >> s; k <= (to - 1) >> s; k++)
      if (solid(alongX ? this.cellAt(c, k) : this.cellAt(k, c))) return c;
    return null;
  }

  // Moves a square footprint of half side r by (dx, dy), x first, stopping each axis flush
  // against a solid cell. Only the cells the leading edge ends in are tested, so a move
  // should be shorter than a cell: a longer one can pass through a one-cell wall.
  slide(body: Body, dx: number, dy: number, r: number, solid: CellTest<T>): void {
    const s = this.cellShift;
    if (dx) {
      const nx = body.x + dx;
      const c = this.blockedAt(dx > 0 ? nx + r - 1 : nx - r, body.y - r, body.y + r, true, solid);
      body.x = c === null ? nx : dx > 0 ? (c << s) - r : ((c + 1) << s) + r;
    }
    if (dy) {
      const ny = body.y + dy;
      const c = this.blockedAt(dy > 0 ? ny + r - 1 : ny - r, body.x - r, body.x + r, false, solid);
      body.y = c === null ? ny : dy > 0 ? (c << s) - r : ((c + 1) << s) + r;
    }
  }

  // Whether no blocking cell lies on the line from (x0, y0) to (x1, y1), sampled every
  // 1 << stepShift units (the ends are not tested).
  lineClear(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    blocks: CellTest<T>,
    stepShift = 7,
  ): boolean {
    const dx = x1 - x0,
      dy = y1 - y0;
    const n = (Math.max(Math.abs(dx), Math.abs(dy)) >> stepShift) + 1;
    for (let i = 1; i < n; i++)
      if (blocks(this.cellUnder(x0 + Math.trunc((dx * i) / n), y0 + Math.trunc((dy * i) / n))))
        return false;
    return true;
  }

  // How far a ray from (x, y) at `angle` (ANGLE_UNITS; 0 is +x, a quarter turn is +y)
  // goes, up to `range`, before a sample lands in a blocking cell.
  rayLength(
    x: number,
    y: number,
    angle: number,
    range: number,
    blocks: CellTest<T>,
    stepShift = 7,
  ): number {
    const [dx, dy] = fixedVector(angle, range);
    const n = (range >> stepShift) + 1;
    for (let i = 1; i <= n; i++)
      if (blocks(this.cellUnder(x + Math.trunc((dx * i) / n), y + Math.trunc((dy * i) / n))))
        return Math.trunc((range * (i - 1)) / n);
    return range;
  }

  // The ends of `rays` + 1 rays spread evenly over facing - fov .. facing + fov, each as
  // far as rayLength lets it go: the outline of a sight cone that stops at what blocks.
  sightFan(
    x: number,
    y: number,
    facing: number,
    fov: number,
    range: number,
    rays: number,
    blocks: CellTest<T>,
    stepShift = 7,
  ): [number, number][] {
    if (!Number.isInteger(rays) || rays < 1) throw new RangeError(`sight fan of ${rays} rays`);
    const out: [number, number][] = [];
    for (let k = 0; k <= rays; k++) {
      const a = facing - fov + Math.trunc((2 * fov * k) / rays);
      const [dx, dy] = fixedVector(a, this.rayLength(x, y, a, range, blocks, stepShift));
      out.push([x + dx, y + dy]);
    }
    return out;
  }
}

export { GridMap, CellTest };
