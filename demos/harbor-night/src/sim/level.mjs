// @ts-check
// The map as the simulation reads it: a poly GridMap of cell kinds, where the run starts
// and which cells block movement. Cells outside the map block too.
import { GridMap } from '@rosie-engine/poly';
import { MAP, TILES } from '../content/map.mjs';
import { CELL_SHIFT } from '../content/tuning.mjs';

/** @typedef {import('../content/map.mjs').TileKind} TileKind */

/** @type {GridMap<TileKind>} */
const LEVEL = GridMap.fromRows(MAP, TILES, CELL_SHIFT);
const found = LEVEL.find((cell) => !!cell.start);
if (!found) throw new RangeError('map has no start');
const START = found;

/** @param {number} col @param {number} row */
const cellAt = (col, row) => LEVEL.cellAt(col, row);

// Whether a cell stops movement; outside the map (null) does.
/** @param {TileKind | null} cell */
const solid = (cell) => (cell ? !!cell.solid : true);

/** @param {number} col @param {number} row */
const solidAt = (col, row) => solid(cellAt(col, row));

// The cell under a point in sub-units.
/** @param {number} x @param {number} y */
const cellUnder = (x, y) => LEVEL.cellUnder(x, y);

export { LEVEL, START, cellAt, solid, solidAt, cellUnder };
