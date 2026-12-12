// @ts-check
// The harbour's geometry, built from the map every frame: a floor quad per cell, boxes for
// walls, containers and crates (a side is drawn only where no taller neighbour hides it),
// the dock's front edge, and animated water below the dock.
import { fixedSin } from '@rosie-engine/core';
import { CELL } from '../content/tuning.mjs';
import { TEXTURES } from '../content/textures.mjs';
import { LEVEL, cellAt } from '../sim/level.mjs';

const WATER_Y = 22; // water surface, below the floor

// Face light (128 = the texture's own color), tinted toward night blue.
const night = (/** @type {number} */ s) => [(s * 12) >> 4, (s * 14) >> 4, s];
const LIGHT = { top: night(124), south: night(96), side: night(72), floor: night(112) };
const N = { up: [0, -1, 0], south: [0, 0, -1], east: [1, 0, 0], west: [-1, 0, 0] };

/** @typedef {import('./view.mjs').View} View */

const FLOOR = /** @type {Record<string, import('../render3d/raster.mjs').Texture>} */ ({
  concrete: TEXTURES.concrete,
  planks: TEXTURES.planks,
  exit: TEXTURES.exit,
});

// Containers next to each other share one paint: the color of their group's first cell.
const paintOf = (() => {
  const paint = new Map();
  for (let row = 0; row < LEVEL.rows; row++)
    for (let col = 0; col < LEVEL.cols; col++) {
      if (cellAt(col, row)?.look !== 'container' || paint.has(row * LEVEL.cols + col)) continue;
      const group = (col * 5 + row * 3) % TEXTURES.containers.length;
      const todo = [[col, row]];
      while (todo.length) {
        const [c, r] = /** @type {number[]} */ (todo.pop());
        const k = r * LEVEL.cols + c;
        if (cellAt(c, r)?.look !== 'container' || paint.has(k)) continue;
        paint.set(k, group);
        todo.push([c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]);
      }
    }
  return (/** @type {number} */ col, /** @type {number} */ row) =>
    TEXTURES.containers[paint.get(row * LEVEL.cols + col) ?? 0];
})();

const heightAt = (/** @type {number} */ col, /** @type {number} */ row) =>
  cellAt(col, row)?.height ?? 0;

/** @param {string} look @param {number} col @param {number} row */
function boxTextures(look, col, row) {
  if (look === 'container') return { top: TEXTURES.containerTop, side: paintOf(col, row) };
  if (look === 'crate') return { top: TEXTURES.crate, side: TEXTURES.crate };
  return { top: TEXTURES.concrete, side: TEXTURES.wall };
}

/** A solid cell: its top and the sides no neighbour as tall covers. */
function drawBox(/** @type {View} */ view, col, row, look, h) {
  const x0 = col * CELL,
    x1 = x0 + CELL,
    zn = -row * CELL,
    zs = zn - CELL,
    y = -h;
  const tex = boxTextures(look, col, row);
  const v0 = 192 - h; // side textures end on a whole tile at the floor
  view.quad(
    [
      [x0, y, zn],
      [x1, y, zn],
      [x1, y, zs],
      [x0, y, zs],
    ],
    N.up,
    'texture-shaded',
    [LIGHT.top],
    [0, 0, 64, 0, 64, 64, 0, 64],
    tex.top,
  );
  const side = (
    /** @type {number[][]} */ pts,
    /** @type {number[]} */ n,
    /** @type {number[]} */ light,
  ) => view.quad(pts, n, 'texture-shaded', [light], [0, v0, 64, v0, 64, 192, 0, 192], tex.side);
  if (heightAt(col, row + 1) < h)
    side(
      [
        [x0, y, zs],
        [x1, y, zs],
        [x1, 0, zs],
        [x0, 0, zs],
      ],
      N.south,
      LIGHT.south,
    );
  if (heightAt(col + 1, row) < h)
    side(
      [
        [x1, y, zs],
        [x1, y, zn],
        [x1, 0, zn],
        [x1, 0, zs],
      ],
      N.east,
      LIGHT.side,
    );
  if (heightAt(col - 1, row) < h)
    side(
      [
        [x0, y, zn],
        [x0, y, zs],
        [x0, 0, zs],
        [x0, 0, zn],
      ],
      N.west,
      LIGHT.side,
    );
}

// Water color and height at a grid corner: slow swells in dark blue.
/** @param {number} col @param {number} row @param {number} frame */
function swell(col, row, frame) {
  const s = fixedSin(frame * 20 + col * 700 + row * 1100) >> 12; // -16..16
  return { y: WATER_Y + (s >> 2), c: [10 + (s >> 1), 22 + s, 52 + s * 2] };
}

/** A water cell, and the dock's front face when dry land is just north of it. */
function drawWater(/** @type {View} */ view, col, row, frame) {
  const x0 = col * CELL,
    x1 = x0 + CELL,
    zn = -row * CELL,
    zs = zn - CELL;
  const k = [
    swell(col, row, frame),
    swell(col + 1, row, frame),
    swell(col + 1, row + 1, frame),
    swell(col, row + 1, frame),
  ];
  view.quad(
    [
      [x0, k[0].y, zn],
      [x1, k[1].y, zn],
      [x1, k[2].y, zs],
      [x0, k[3].y, zs],
    ],
    N.up,
    'gouraud',
    k.map((q) => q.c),
    null,
    undefined,
    true,
  );
  const north = cellAt(col, row - 1);
  if (north && north.look !== 'water')
    view.quad(
      [
        [x0, 0, zn],
        [x1, 0, zn],
        [x1, WATER_Y + 6, zn],
        [x0, WATER_Y + 6, zn],
      ],
      N.south,
      'texture-shaded',
      [LIGHT.south],
      [0, 0, 64, 0, 64, 28, 0, 28],
      TEXTURES.planks,
      true,
    );
}

/** Every cell of the map. @param {View} view @param {number} frame */
function drawLevel(view, frame) {
  for (let row = 0; row < LEVEL.rows; row++)
    for (let col = 0; col < LEVEL.cols; col++) {
      const cell = /** @type {import('../content/map.mjs').TileKind} */ (cellAt(col, row));
      if (cell.look === 'water') drawWater(view, col, row, frame);
      else if (cell.solid) drawBox(view, col, row, cell.look, cell.height ?? CELL);
      else {
        const x0 = col * CELL,
          zn = -row * CELL;
        view.quad(
          [
            [x0, 0, zn],
            [x0 + CELL, 0, zn],
            [x0 + CELL, 0, zn - CELL],
            [x0, 0, zn - CELL],
          ],
          N.up,
          'texture-shaded',
          [LIGHT.floor],
          [0, 0, 64, 0, 64, 64, 0, 64],
          FLOOR[cell.look],
          true,
        );
      }
    }
}

export { drawLevel, LIGHT, N };
