// @ts-check
// The map as the simulation reads it: cell kinds by column and row, where the run starts
// and which cells block movement. Cells outside the map block too.
import { MAP, TILES } from '../content/map.mjs';
import { CELL_SHIFT } from '../content/tuning.mjs';

/** @typedef {import('../content/map.mjs').TileKind} TileKind */

/** @param {readonly string[]} rows @param {Record<string, TileKind>} tiles */
function parseLevel(rows, tiles) {
  const cols = rows[0].length;
  /** @type {TileKind[]} */
  const cells = [];
  let start = null;
  rows.forEach((line, row) => {
    if (line.length !== cols)
      throw new RangeError(`map row ${row} is ${line.length} wide, not ${cols}`);
    [...line].forEach((ch, col) => {
      const kind = tiles[ch];
      if (!kind) throw new RangeError(`map row ${row}: unknown cell '${ch}'`);
      if (kind.start) start = { col, row };
      cells.push(kind);
    });
  });
  if (!start) throw new RangeError('map has no start');
  return {
    cols,
    rows: rows.length,
    cells,
    start: /** @type {{col: number, row: number}} */ (start),
  };
}

const LEVEL = parseLevel(MAP, TILES);

/** @param {number} col @param {number} row */
const cellAt = (col, row) =>
  col < 0 || row < 0 || col >= LEVEL.cols || row >= LEVEL.rows
    ? null
    : LEVEL.cells[row * LEVEL.cols + col];

/** @param {number} col @param {number} row */
const solidAt = (col, row) => {
  const cell = cellAt(col, row);
  return cell ? !!cell.solid : true;
};

// The cell under a point in sub-units.
/** @param {number} x @param {number} y */
const cellUnder = (x, y) => cellAt(x >> CELL_SHIFT, y >> CELL_SHIFT);

export { LEVEL, parseLevel, cellAt, solidAt, cellUnder };
