// @ts-check
// The court, built once: a stone floor in tiles (ground, drawn first), a plaster and timber
// wall with wooden boards at its foot behind it under a dark eave, two lacquered pillars and paper lanterns whose glow
// is added to the picture.
import {
  Billboard,
  Geometry,
  Group,
  Mesh,
  boxGeometry,
  cylinderGeometry,
  polyTexture,
  semiTexture,
} from '@rosie-engine/poly';
import { TEXTURES } from '../content/textures.mjs';

/** @typedef {import('@rosie-engine/poly').Face} Face */

/** A poly texture from a content texture. @param {{ w: number, h: number, texels: Uint8Array, colors: number[][], semi: number[] }} t */
const texture = (t) => polyTexture(t.w, t.h, t.texels, t.colors, { semi: t.semi });

const TILE = 64;
const UV = [0, 0, 64, 0, 64, 64, 0, 64];

/**
 * A grid of square tiles, each with the whole texture: `corner(i, j)` gives the corner
 * position at column i, row j; `normal` is every tile's normal.
 * @param {number} cols @param {number} rows @param {(i: number, j: number) => number[]} corner
 * @param {number[]} normal
 */
function tiles(cols, rows, corner, normal) {
  /** @type {number[][]} */
  const positions = [];
  /** @type {Face[]} */
  const faces = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) positions.push(corner(i, j));
  const at = (/** @type {number} */ i, /** @type {number} */ j) => j * (cols + 1) + i;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++)
      faces.push({ idx: [at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), at(i, j)], normal, uv: UV });
  return new Geometry(positions, faces);
}

const WALL_Z = 300;
const floor = new Mesh(
  tiles(16, 8, (i, j) => [(i - 8) * TILE, 0, WALL_Z - j * TILE], [0, -1, 0]),
  { map: texture(TEXTURES.floor), ground: true },
);
const wallTiles = (/** @type {number} */ row, /** @type {number} */ rows) =>
  tiles(18, rows, (i, j) => [(i - 9) * TILE, -(j + row) * TILE, WALL_Z], [0, 0, -1]);
const panels = new Mesh(wallTiles(0, 1), { map: texture(TEXTURES.panel) });
const wall = new Mesh(wallTiles(1, 2), { map: texture(TEXTURES.wall) });
const eave = new Mesh(boxGeometry(1200, 14, 60, { origin: 'center' }), { color: [70, 34, 30] });
eave.position.set(0, -3 * TILE - 4, WALL_Z - 10);

const LACQUER = [150, 36, 28];
const pillars = [-1, 1].map((side) => {
  const p = new Mesh(cylinderGeometry(12, 3 * TILE, 10), { color: LACQUER });
  p.position.set(side * 360, 0, WALL_Z - 30);
  return p;
});

const LANTERN = texture(TEXTURES.lantern),
  GLOW = semiTexture(texture(TEXTURES.glow));
// The lanterns are lit from inside, so fog does not dim them; their glow on the wall fades
// with the fog like the wall does.
const lanterns = [-270, -90, 90, 270].flatMap((x) => {
  const glow = new Billboard(GLOW, 150, 150, { blending: 'add' }, 'center');
  glow.position.set(x, -150, WALL_Z - 24);
  const lamp = new Billboard(LANTERN, 34, 34, { fog: false }, 'center');
  lamp.position.set(x, -150, WALL_Z - 26);
  return [glow, lamp];
});

// Ground meshes draw in the order added: the floor first, so shadows land on it.
const arena = new Group().add(floor, panels, wall, eave, ...pillars, ...lanterns);

export { arena, texture };
