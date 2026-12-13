// @ts-check
// Exhibits four to six (see rooms-a for the shape of a room):
// - Near plane: one big floor face and two brick pillars, the camera almost touching one.
// - 15-bit color: a dusk banner shaded from corner colors and a smooth lit ball.
// - Semi-transparency: four glass panes, one per mix, over bright bars, and two pairs of
//   overlapping panes (blend and add) whose order the mode swaps.
import { Mesh, boxGeometry, sphereGeometry } from '@rosie-engine/poly';
import { BAR_COLORS, TEXTURES } from '../content/textures.mjs';
import { boxUv, floorQuad, panel } from './shapes.mjs';
import { at, bay } from './rooms-a.mjs';

/** @typedef {import('./rooms-a.mjs').Room} Room */
/** @typedef {import('./view.mjs').Settings} Settings */

/** @type {Settings[]} */
const NEAR_MODES = [
  { near: 'drop' },
  { near: 'clip' },
  { near: 'subdivide', subdivideSize: 32, subdivideLevels: 3 },
];

/** @returns {Room} */
function nearRoom() {
  const floor = new Mesh(floorQuad(-192, -256, 192, 256, 384, 512), {
    map: TEXTURES.floor,
    ground: true,
  });
  const brick = { map: TEXTURES.brick };
  const pillars = [
    [0, 40],
    [110, 150],
  ].map(([x, z]) => at(new Mesh(boxGeometry(64, 160, 64, { uv: boxUv(64, 160) }), brick), x, 0, z));
  const bench = at(new Mesh(boxGeometry(200, 30, 40), { color: [110, 90, 70] }), -20, 0, 170);
  // One long brick face down the west side: it reaches behind the visitor.
  const wall = at(new Mesh(panel(500, 150, 500, 150), brick), -150, 0, 0);
  wall.rotation.y = -1024; // faces east
  return {
    group: bay(3, [floor, wall, ...pillars, bench]),
    apply: (mode) => /** @type {Settings} */ (NEAR_MODES[mode]),
  };
}

/** @returns {Room} */
function ditherRoom() {
  const banner = at(
    new Mesh(
      panel(360, 150, 0, 0, [
        [20, 18, 70],
        [150, 76, 78],
      ]),
      { vertexColors: true, lit: false },
    ),
    0,
    -10,
    250,
  );
  const ball = at(new Mesh(sphereGeometry(40, 16, 12), { color: [196, 196, 212] }), 60, -88, 130);
  const plinth = at(new Mesh(boxGeometry(60, 48, 60), { color: [70, 66, 80] }), 60, 0, 130);
  return {
    group: bay(4, [banner, plinth, ball]),
    apply: (mode) => (mode ? { dither: false } : {}),
  };
}

const PANE = [72, 140, 230];
const RED = [230, 40, 40],
  BLUE = [40, 80, 240];

/** @returns {Room} */
function glassRoom() {
  // Sixteen bright strips behind the glass, so each mix shows over every kind of color.
  const bars = BAR_COLORS.concat(BAR_COLORS).map((color, k) =>
    at(new Mesh(panel(22, 150), { color, lit: false }), -165 + k * 22, -4, 250),
  );
  /** @type {import('@rosie-engine/poly').SemiMode[]} */
  const mixes = ['blend', 'add', 'subtract', 'quarter'];
  const panes = mixes.map((blending, k) =>
    at(new Mesh(panel(60, 50), { color: PANE, blending }), -126 + k * 84, -84, 200),
  );
  // Two pairs: [red, blue] blended on the left, added on the right.
  const pairs = /** @type {const} */ (['blend', 'add']).map((blending, k) =>
    [RED, BLUE].map((color, j) =>
      at(new Mesh(panel(60, 40), { color, blending }), (k ? 70 : -110) + j * 32, -20, 200),
    ),
  );
  return {
    group: bay(5, [...bars, ...panes, ...pairs.flat()]),
    apply: (mode) => {
      // The pane drawn last is the nearer one: 8 units is two ordering-table buckets.
      for (const [red, blue] of pairs) {
        red.position.z = mode ? 200 : 192;
        blue.position.z = mode ? 192 : 200;
      }
      return {};
    },
  };
}

export { nearRoom, ditherRoom, glassRoom };
