// @ts-check
// The harbour as meshes. The floor, walls, containers and crates are built once from the
// map with poly's gridMesh (it leaves out the sides a taller neighbour hides); the water
// below the dock is one mesh whose corners swell every frame, with the dock's front edge.
import { fixedSin } from '@rosie-engine/core';
import { Geometry, Group, Mesh, gridMesh } from '@rosie-engine/poly';
import { CELL } from '../content/tuning.mjs';
import { TEXTURES } from '../content/textures.mjs';
import { LEVEL, cellAt } from '../sim/level.mjs';

/** @typedef {import('@rosie-engine/poly').Material} Material */
/** @typedef {import('@rosie-engine/poly').Face} Face */

const WATER_Y = 22; // water surface, below the floor
const TOP_UV = [0, 0, 64, 0, 64, 64, 0, 64];
// Side textures end on a whole tile at the floor, however tall the block.
const sideUv = (/** @type {number} */ h) => [0, 192 - h, 64, 192 - h, 64, 192, 0, 192];

/** @type {(map: import('@rosie-engine/poly').PolyTexture, ground?: boolean) => Material} */
const textured = (map, ground = false) => ({ map, ground });
const FLOOR = {
  concrete: textured(TEXTURES.concrete, true),
  planks: textured(TEXTURES.planks, true),
  exit: textured(TEXTURES.exit, true),
};
const WALL = { top: textured(TEXTURES.concrete), side: textured(TEXTURES.wall) };
const CRATE = textured(TEXTURES.crate);
const CONTAINER_TOP = textured(TEXTURES.containerTop);
const PAINTS = TEXTURES.containers.map((t) => textured(t));

// Containers next to each other share one paint: a flood fill over the map.
const paint = new Map();
for (let row = 0; row < LEVEL.rows; row++)
  for (let col = 0; col < LEVEL.cols; col++) {
    if (cellAt(col, row)?.look !== 'container' || paint.has(row * LEVEL.cols + col)) continue;
    const group = (col * 5 + row * 3) % PAINTS.length;
    const todo = [[col, row]];
    while (todo.length) {
      const [c, r] = /** @type {number[]} */ (todo.pop());
      const k = r * LEVEL.cols + c;
      if (cellAt(c, r)?.look !== 'container' || paint.has(k)) continue;
      paint.set(k, group);
      todo.push([c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]);
    }
  }

/** @param {import('../content/map.mjs').TileKind} cell @param {number} col @param {number} row */
function look(cell, col, row) {
  const h = cell.height ?? 0;
  if (cell.look === 'water') return null;
  if (cell.look === 'container')
    return {
      height: h,
      top: CONTAINER_TOP,
      side: PAINTS[paint.get(row * LEVEL.cols + col)],
      topUv: TOP_UV,
      sideUv: sideUv(h),
    };
  if (cell.look === 'crate') return { height: h, top: CRATE, topUv: TOP_UV, sideUv: sideUv(h) };
  if (cell.solid) return { height: h, ...WALL, topUv: TOP_UV, sideUv: sideUv(h) };
  return { height: 0, top: FLOOR[/** @type {keyof typeof FLOOR} */ (cell.look)], topUv: TOP_UV };
}

// Water color and height at a grid corner: slow swells in dark blue.
/** @param {number} col @param {number} row @param {number} frame */
function swell(col, row, frame) {
  const s = fixedSin(frame * 20 + col * 700 + row * 1100) >> 12; // -16..16
  return { y: WATER_Y + (s >> 2), c: [10 + (s >> 1), 22 + s, 52 + s * 2] };
}

const WATER = LEVEL.cells.flatMap((c, i) =>
  c.look === 'water' ? [[i % LEVEL.cols, Math.trunc(i / LEVEL.cols)]] : [],
);
const water = new Mesh(new Geometry([], []), { vertexColors: true, lit: false, ground: true });

// The dock's front faces: where dry land is just north of the water.
/** @type {number[][]} */
const dockPts = [];
/** @type {Face[]} */
const dockFaces = [];
for (const [col, row] of WATER) {
  const north = cellAt(col, row - 1);
  if (!north || north.look === 'water') continue;
  const x0 = col * CELL,
    zn = -row * CELL,
    b = dockPts.length;
  dockPts.push(
    [x0, 0, zn],
    [x0 + CELL, 0, zn],
    [x0 + CELL, WATER_Y + 6, zn],
    [x0, WATER_Y + 6, zn],
  );
  dockFaces.push({
    idx: [b, b + 1, b + 2, b + 3],
    normal: [0, 0, -1],
    uv: [0, 0, 64, 0, 64, 28, 0, 28],
  });
}
const dock = new Mesh(new Geometry(dockPts, dockFaces), { map: TEXTURES.planks, ground: true });

// The level: built once. Floors draw first (ground), then the water and the dock's edge.
const level = new Group().add(gridMesh(LEVEL, CELL, look), water, dock);

// Moves the water's corners for this frame.
function updateWater(/** @type {number} */ frame) {
  /** @type {number[][]} */
  const positions = [];
  /** @type {Face[]} */
  const faces = [];
  for (const [col, row] of WATER) {
    const k = [
      swell(col, row, frame),
      swell(col + 1, row, frame),
      swell(col + 1, row + 1, frame),
      swell(col, row + 1, frame),
    ];
    const x0 = col * CELL,
      zn = -row * CELL,
      b = positions.length;
    positions.push(
      [x0, k[0].y, zn],
      [x0 + CELL, k[1].y, zn],
      [x0 + CELL, k[2].y, zn - CELL],
      [x0, k[3].y, zn - CELL],
    );
    faces.push({ idx: [b, b + 1, b + 2, b + 3], normal: [0, -1, 0], colors: k.map((q) => q.c) });
  }
  water.geometry = new Geometry(positions, faces);
}

export { level, updateWater };
