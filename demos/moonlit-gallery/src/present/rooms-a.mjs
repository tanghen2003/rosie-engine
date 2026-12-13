// @ts-check
// The first three exhibits as meshes, each a Group at its bay's center (bay-local
// coordinates: x east, z north, y down). Each exhibit's apply(mode, frame) poses its
// pieces and returns the settings its mode asks of the renderer.
// - Affine textures: one big mosaic floor face, a ramp and a wall panel, drawn whole or
//   subdivided.
// - Vertex snapping: a slowly turning totem, a mobile of thin bars and a fine tapestry.
// - No depth buffer: two crossing slabs, a pillar with a panel through it, and a block of
//   cubes given to the ordering table nearest first.
import { Group, Mesh, boxGeometry } from '@rosie-engine/poly';
import { TEXTURES } from '../content/textures.mjs';
import { bayCenter } from '../sim/level.mjs';
import { boxUv, floorQuad, panel, ramp } from './shapes.mjs';

/** @typedef {import('./view.mjs').Settings} Settings */
/**
 * @typedef {{ group: Group, apply: (mode: number, frame: number) => Settings,
 *   prepare?: (mode: number, frame: number, scene: import("@rosie-engine/poly").Scene,
 *     eye: { eye: number[], look: number[] }) => void }} Room
 */

// A group at bay b's center holding the given objects.
/** @param {number} b @param {import('@rosie-engine/poly').Object3D[]} parts */
function bay(b, parts) {
  const g = new Group(),
    [x, z] = bayCenter(b);
  g.position.set(x, 0, z);
  g.add(...parts);
  return g;
}

/** @template {import('@rosie-engine/poly').Object3D} T @param {T} o @param {number} x @param {number} y @param {number} z @returns {T} */
function at(o, x, y, z) {
  o.position.set(x, y, z);
  return o;
}

/** @returns {Room} */
function affineRoom() {
  const mosaic = { map: TEXTURES.mosaic };
  const floor = new Mesh(floorQuad(-192, -256, 192, 256, 192, 256), {
    map: TEXTURES.mosaic,
    ground: true,
  });
  const slope = at(new Mesh(ramp(256, 120, 40, 250, 256, 256), mosaic), 0, 0, 0);
  const wall = at(new Mesh(panel(320, 150, 320, 150), mosaic), 188, 0, 96);
  wall.rotation.y = 1024; // faces west, into the bay
  return {
    group: bay(0, [floor, slope, wall]),
    apply: (mode) =>
      mode ? { near: 'subdivide', subdivideSize: 16, subdivideLevels: 4 } : { near: 'clip' },
  };
}

/** @returns {Room} */
function wobbleRoom() {
  const marble = { map: TEXTURES.marble };
  const plinth = at(new Mesh(boxGeometry(80, 40, 80, { uv: boxUv(64, 32) }), marble), 0, 0, 60);
  const TOTEM = [
    [210, 190, 120],
    [120, 170, 210],
    [220, 120, 90],
  ];
  const parts = [56, 40, 26].map((w, k) =>
    at(new Mesh(boxGeometry(w, 34, w), { color: TOTEM[k] }), 0, -40 - k * 34, 60),
  );
  const bars = [0, 1, 2, 3, 4].map((k) =>
    at(
      new Mesh(boxGeometry(110, 3, 3), { color: [220, 200, 150] }),
      -90 + k * 45,
      -96 - (k & 1) * 24,
      200,
    ),
  );
  const cloth = at(
    new Mesh(panel(320, 130, 256, 104), { map: TEXTURES.tapestry, color: [60, 60, 60] }),
    0,
    -14,
    250,
  );
  return {
    group: bay(1, [plinth, ...parts, ...bars, cloth]),
    apply: (mode, frame) => {
      parts.forEach((p, k) => (p.rotation.y = (frame * (k === 1 ? -3 : k + 1)) & 4095));
      bars.forEach((b, k) => (b.rotation.y = (frame * (k + 1) + k * 700) & 4095));
      return mode ? { subpixel: true } : {};
    },
  };
}

const OT_MODES = [{}, { buckets: 16, zShift: 8 }, { buckets: 4096, zShift: 0 }];

/** @returns {Room} */
function sortRoom() {
  // Two slabs crossing in an X that also crosses in depth: each is nearer on one side.
  const slabs = [1, -1].map((k) => {
    const color = k > 0 ? [200, 80, 60] : [70, 130, 210];
    const m = at(new Mesh(boxGeometry(210, 26, 26, { origin: 'center' }), { color }), 0, -84, 90);
    m.rotation.set(0, 260 * k, 420 * k);
    return m;
  });
  const stand = at(new Mesh(boxGeometry(30, 50, 30), { color: [90, 84, 80] }), 0, 0, 90);
  const pillar = at(
    new Mesh(boxGeometry(44, 150, 44, { uv: boxUv(64, 128) }), { map: TEXTURES.brick }),
    -120,
    0,
    150,
  );
  const sign = at(
    new Mesh(panel(130, 50), { color: [230, 200, 70], doubleSided: true }),
    -120,
    -60,
    150,
  );
  sign.rotation.y = 400;
  // The cubes, nearest row first: in a coarse bucket the far ones are drawn over them.
  const cubes = [];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      cubes.push(
        at(
          new Mesh(boxGeometry(30, 30, 30), {
            color: (r + c) & 1 ? [80, 170, 90] : [220, 220, 200],
          }),
          70 + c * 34,
          0,
          -10 + r * 34,
        ),
      );
  return {
    group: bay(2, [stand, ...slabs, pillar, sign, ...cubes]),
    apply: (mode) => /** @type {Settings} */ (OT_MODES[mode]),
  };
}

export { affineRoom, wobbleRoom, sortRoom, bay, at };
