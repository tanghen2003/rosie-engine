// @ts-check
// The floor plan as the simulation reads it: a poly GridMap of cells, which bay a point is
// in, and each exhibit's camera pose in sub-units. Cells outside the map block movement.
import { GridMap } from '@rosie-engine/poly';
import { MAP, TILES } from '../content/map.mjs';
import { EXHIBITS } from '../content/exhibits.mjs';
import { BAYS, BAY_COLS, CELL, CELL_SHIFT, ROWS, SUB } from '../content/tuning.mjs';

/** @typedef {import('../content/map.mjs').TileKind} TileKind */

/** @type {GridMap<TileKind>} */
const LEVEL = GridMap.fromRows(MAP, TILES, CELL_SHIFT);

// Whether a cell stops movement; outside the map (null) does.
/** @param {TileKind | null} cell */
const solid = (cell) => (cell ? !!cell.solid : true);

/** @param {number} col @param {number} row */
const solidAt = (col, row) => solid(LEVEL.cellAt(col, row));

// The center of bay b in world units: [x, z] (z runs north, rows run south).
/** @param {number} b */
const bayCenter = (b) => [(b * BAY_COLS + 4) * CELL, -(ROWS >> 1) * CELL];

// The bay a point (sub-units) is in, 0 .. BAYS - 1.
/** @param {number} x */
function bayOf(x) {
  const b = Math.trunc(((x >> CELL_SHIFT) - 1) / BAY_COLS);
  return b <= 0 ? 0 : b >= BAYS ? BAYS - 1 : b; // <= 0: trunc gives -0 west of column 1
}

// Where the camera stands for exhibit i, in sub-units.
/** @param {number} i */
function poseOf(i) {
  const p = EXHIBITS[i].pose,
    [cx, cz] = bayCenter(i);
  return { x: (cx + p.lx) * SUB, y: -(cz + p.lz) * SUB, yaw: p.yaw, pitch: p.pitch };
}

export { LEVEL, solid, solidAt, bayCenter, bayOf, poseOf };
