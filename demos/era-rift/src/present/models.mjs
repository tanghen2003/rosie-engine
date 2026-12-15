// @ts-check
// The 32-bit era's models: the room as boxes, hills as pyramids, the player as a jointed
// figure and the foe as a ball with an eye. UNIT world units are one room pixel.
import {
  Geometry,
  Group,
  Mesh,
  boxGeometry,
  polyTexture,
  sphereGeometry,
} from '@rosie-engine/poly';
import { BLOCK, H, ROOM, W } from '../content/room.mjs';

const UNIT = 4;
const DEPTH = 40 * UNIT; // how far the blocks go back
const worldX = (/** @type {number} */ x) => (x - W / 2) * UNIT;
const worldY = (/** @type {number} */ y) => (y - H / 2) * UNIT;

const STONE = polyTexture(
  16,
  16,
  Uint8Array.from({ length: 256 }, (_, i) => {
    const x = i & 15,
      y = i >> 4;
    if (x === 0 || y === 0) return 5;
    if (x === 15 || y === 15) return 1;
    return 2 + (((x * 7) ^ (y * 5)) % 11 === 0 ? 2 : (x + y) >> 4);
  }),
  [0x584058, 0xa07868, 0x906858, 0xb89078, 0xd8b088].map((c) => [c >> 16, (c >> 8) & 255, c & 255]),
);

// A box for every solid block, with only the faces that can be seen.
function roomModel() {
  const room = new Group();
  const solid = (/** @type {number} */ c, /** @type {number} */ r) => ROOM[r]?.[c] === '#';
  const uv = [0, 0, 15, 0, 15, 15, 0, 15];
  for (let r = 0; r < ROOM.length; r++)
    for (let c = 0; c < ROOM[r].length; c++) {
      if (!solid(c, r)) continue;
      /** @type {import('@rosie-engine/poly').BoxSide[]} */
      const sides = ['south'];
      if (!solid(c, r - 1)) sides.push('top');
      if (r < ROOM.length - 1 && !solid(c, r + 1)) sides.push('bottom');
      if (c > 0 && !solid(c - 1, r)) sides.push('west');
      if (c < ROOM[r].length - 1 && !solid(c + 1, r)) sides.push('east');
      const size = BLOCK * UNIT;
      const block = new Mesh(
        boxGeometry(size, size, DEPTH, {
          sides,
          uv: { south: uv, top: uv, bottom: uv, west: uv, east: uv },
        }),
        { map: STONE },
      );
      block.position.set(worldX(c * BLOCK + BLOCK / 2), worldY((r + 1) * BLOCK), DEPTH / 2);
      room.add(block);
    }
  return room;
}

// A four-sided hill of half-width r and height h, its corners toward the eye.
function hill(/** @type {number} */ r, /** @type {number} */ h, /** @type {number[]} */ color) {
  const faces = [
    { idx: [4, 3, 2], normal: [1, -1, -1] },
    { idx: [4, 2, 1], normal: [-1, -1, -1] },
  ];
  const corners = [
    [0, 0, r],
    [-r, 0, 0],
    [0, 0, -r],
    [r, 0, 0],
    [0, -h, 0],
  ];
  return new Mesh(new Geometry(corners, faces), { color, doubleSided: true });
}

function landscape() {
  const land = new Group();
  const put = (/** @type {Mesh} */ m, /** @type {number} */ x, /** @type {number} */ z) => {
    m.position.set(x, worldY(192), z);
    land.add(m);
  };
  for (const [x, z, r, h] of [
    [-1500, 2400, 900, 1150],
    [-300, 2600, 1000, 1400],
    [900, 2500, 900, 1050],
    [1900, 2600, 900, 1300],
  ])
    put(hill(r, h, [92, 68, 112]), x, z);
  for (const [x, z, r, h] of [
    [-900, 1300, 620, 560],
    [100, 1400, 640, 480],
    [950, 1300, 620, 620],
  ])
    put(hill(r, h, [60, 48, 88]), x, z);
  return land;
}

const part = (
  /** @type {number[]} */ size,
  /** @type {number[]} */ at,
  /** @type {number[]} */ color,
  /** @type {'bottom' | 'top'} */ origin = 'bottom',
) => {
  const m = new Mesh(boxGeometry(size[0], size[1], size[2], { origin }), { color });
  m.position.set(at[0], at[1], at[2]);
  return m;
};

// The player, standing on its origin and facing the eye; legs and arms hang from joints.
function playerModel() {
  const suit = [232, 120, 32],
    dark = [168, 72, 24],
    blue = [72, 104, 184];
  const limb = (
    /** @type {number} */ x,
    /** @type {number} */ y,
    /** @type {number} */ long,
    /** @type {number[]} */ c,
  ) => {
    const l = new Group();
    l.position.set(x, y, 0);
    l.add(
      part([12, long, 14], [0, 0, 0], c, 'top'),
      part([14, 10, 20], [0, long - 8, -3], blue, 'top'),
    );
    return l;
  };
  const legs = [limb(-9, -32, 30, dark), limb(9, -32, 30, dark)],
    arms = [limb(-23, -60, 22, suit), limb(23, -60, 22, suit)];
  const figure = new Group();
  // The face stands a little off the head, so the ordering table always puts it in front.
  figure.add(
    part([30, 8, 22], [0, -30, 0], blue),
    part([32, 26, 24], [0, -38, 0], suit),
    part([36, 32, 34], [0, -64, 0], suit),
    part([30, 16, 2], [0, -68, -23], [248, 224, 184]),
    part([6, 12, 2], [-7, -70, -28], [40, 56, 104]),
    part([6, 12, 2], [7, -70, -28], [40, 56, 104]),
    ...legs,
    ...arms,
  );
  return { figure, legs, arms };
}

function foeModel() {
  const ball = new Group();
  const round = (
    /** @type {number} */ r,
    /** @type {number} */ z,
    /** @type {number[]} */ color,
  ) => {
    const m = new Mesh(sphereGeometry(r, 12, 8), { color });
    m.position.set(0, 0, z);
    return m;
  };
  ball.add(
    round(58, 0, [216, 56, 56]),
    round(27, -38, [248, 248, 240]),
    round(12, -62, [32, 16, 40]),
  );
  const studs = [0, 1].map(() => round(14, 0, [240, 144, 104]));
  return { ball, studs };
}

export { UNIT, worldX, worldY, roomModel, landscape, playerModel, foeModel };
