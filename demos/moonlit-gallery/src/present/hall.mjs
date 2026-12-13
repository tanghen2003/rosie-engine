// @ts-check
// The gallery itself: the scene with its night sky, ambient light and moon, and the walls
// and tiled floors built once from the floor plan with poly's gridMesh. Bays whose exhibit
// lays its own floor (one big face, for the affine and near-plane exhibits) get no tiles.
import { Scene, gridMesh, rgb15 } from '@rosie-engine/poly';
import { BAY_COLS, CELL, WALL_HEIGHT } from '../content/tuning.mjs';
import { TEXTURES } from '../content/textures.mjs';
import { LEVEL } from '../sim/level.mjs';

const OWN_FLOOR = [0, 3]; // bays whose exhibit draws its floor itself

const SKY = rgb15(10, 12, 26);
const AMBIENT = [70, 70, 80];
const MOON = [{ direction: [-2, -4, -3], color: [76, 72, 64] }];

const scene = new Scene();
scene.background = SKY;
scene.ambient = AMBIENT;
scene.lights = MOON;

const TILE_UV = [0, 0, 64, 0, 64, 64, 0, 64];
const FLOOR = { map: TEXTURES.floor, ground: true };
const WALL = { map: TEXTURES.plaster };

/** @param {import('../content/map.mjs').TileKind} cell @param {number} col */
function look(cell, col) {
  if (cell.solid)
    return {
      height: WALL_HEIGHT,
      top: WALL,
      topUv: TILE_UV,
      sideUv: [0, 0, 64, 0, 64, WALL_HEIGHT, 0, WALL_HEIGHT],
    };
  const bay = Math.trunc((col - 1) / BAY_COLS);
  if (col % BAY_COLS !== 0 && OWN_FLOOR.includes(bay)) return null;
  return { height: 0, top: FLOOR, topUv: TILE_UV };
}

// The floor meshes come first in the scene, so the ground pass draws them before decals.
scene.add(gridMesh(LEVEL, CELL, look));

export { scene, SKY, AMBIENT, MOON };
