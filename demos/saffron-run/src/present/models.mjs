// @ts-check
// The things on the sand, every face one quad with a whole texture: the skiff and its pilot,
// the gates with cloth that waves, rocks, palms and dust devils. Shadows are meshes of every
// other pixel: the only kind of see-through a quad has over the planes.
import { fixedSin, fixedVector } from '@rosie-engine/core';
import { Geometry, Group, boxGeometry, discGeometry, planeGeometry } from '@rosie-engine/poly';
import { QuadMesh, QuadSprite, paletteCode } from '@rosie-engine/quad';
import { GATE } from '../content/tuning.mjs';
import * as T from '../content/textures.mjs';

/** @typedef {import('@rosie-engine/poly').Object3D} Object3D */
/** @typedef {import('@rosie-engine/poly').Face} Face */
/** @typedef {import('@rosie-engine/quad').QuadMaterial} QuadMaterial */

/** @template {Object3D} O @param {O} o @param {number} x @param {number} y @param {number} z @returns {O} */
const place = (o, x, y, z) => {
  o.position.set(x, y, z);
  return o;
};
const SHADE = { color: [56, 24, 48], lit: false, mesh: true, ground: true };
const shadow = (/** @type {Geometry} */ g) => new QuadMesh(g, null, { ...SHADE });
/** @param {number[]} size @param {number[]} color @param {import('@rosie-engine/poly').BoxOptions} [o] */
const block = ([w, h, d], color, o) => new QuadMesh(boxGeometry(w, h, d, o), null, { color });

// A face and its back, so that it shows from both sides.
/** @param {number[][]} positions @param {number[][]} faces @param {number[]} normal */
function twoSided(positions, faces, normal) {
  /** @type {Face[]} */
  const list = faces.flatMap(([a, b, c, d]) => [
    { idx: [a, b, c, d], normal },
    { idx: [b, a, d, c], normal: normal.map((v) => -v) },
  ]);
  return new Geometry(positions, list);
}

// The hull: a deck that narrows to a raised prow.
function hull() {
  const positions = [
    [-15, -24, -34], // deck: stern, waist, prow
    [15, -24, -34],
    [-16, -22, 12],
    [16, -22, 12],
    [0, -32, 48],
    [-11, -10, -32], // keel
    [11, -10, -32],
    [-12, -10, 12],
    [12, -10, 12],
    [0, -14, 40],
  ];
  /** @type {Face[]} */
  const faces = [
    { idx: [2, 3, 1, 0], normal: [0, -1, 0] },
    { idx: [4, 4, 3, 2], normal: [0, -4, -1] },
    { idx: [0, 1, 6, 5], normal: [0, 0, -1] },
    { idx: [3, 2, 7, 8], normal: [0, 0, 1] },
    { idx: [1, 3, 8, 6], normal: [1, 0, 0] },
    { idx: [2, 0, 5, 7], normal: [-1, 0, 0] },
    { idx: [3, 4, 9, 8], normal: [3, 0, 1] },
    { idx: [4, 2, 7, 9], normal: [-3, 0, 1] },
  ];
  const { planks, hullSide } = T;
  return new QuadMesh(
    new Geometry(
      positions,
      faces.filter((_, i) => i !== 3),
    ),
    [planks, planks, ...Array(5).fill(hullSide)],
  );
}

// The skiff, facing north. `turn` holds what leans with it; the sail and the flames are
// changed by the presenter.
function makeSkiff() {
  const sail = new QuadMesh(
    twoSided(
      [
        [0, -92, 4],
        [0, -84, -30],
        [0, -36, -36],
        [0, -36, 4],
      ],
      [[0, 1, 2, 3]],
      [1, 0, 0],
    ),
    T.sail,
    { calc: 'blend', lit: false },
  );
  const flames = [-1, 1].map((side) =>
    place(
      new QuadMesh(planeGeometry(8, 30), null, { color: [112, 232, 224], lit: false, mesh: true }),
      side * 7,
      -16,
      -52,
    ),
  );
  const pilot = new Group().add(
    block([12, 14, 9], [60, 92, 112]),
    place(block([9, 9, 9], [232, 220, 196]), 0, -14, 0),
    place(block([10, 3, 11], [216, 72, 48]), 0, -12, 0),
  );
  const turn = new Group().add(
    ...[-1, 1].flatMap((side) => [
      place(block([5, 4, 74], [100, 60, 48]), side * 24, -1, 2),
      place(block([4, 12, 4], [132, 88, 60]), side * 22, -5, 18),
      place(block([4, 12, 4], [132, 88, 60]), side * 22, -5, -18),
    ]),
    hull(),
    place(pilot, 0, -23, -18),
    place(block([3, 76, 3], [148, 100, 64]), 0, -22, 8),
    sail,
    ...flames,
  );
  return { group: new Group().add(shadow(planeGeometry(44, 74)), turn), turn, sail, flames, pilot };
}

// The waving cloth between a gate's posts: a row of quads whose corners move.
const FOLDS = 6;
/** @param {number} frame */
function wavingCloth(frame) {
  const w = GATE.half * 2 - 8;
  const positions = Array.from({ length: FOLDS + 1 }, (_, i) => {
    const x = Math.trunc((w * i) / FOLDS) - w / 2;
    const z = (fixedSin(frame * 40 + i * 900) * 9) >> 16,
      up = (fixedSin(frame * 40 + i * 900 + 700) * 4) >> 16;
    return [
      [x, -150, 0],
      [x, -112 + up, z],
    ];
  }).flat();
  const faces = Array.from({ length: FOLDS }, (_, i) => [i * 2, i * 2 + 2, i * 2 + 3, i * 2 + 1]);
  return twoSided(positions, faces, [0, 0, -1]);
}

/** @param {import('../sim/course.mjs').Spot} g */
function makeGate(g) {
  const posts = [-GATE.half, GATE.half].flatMap((x) => [
    place(shadow(planeGeometry(24, 44)), x + 10, 0, 14),
    place(
      new QuadMesh(
        boxGeometry(18, 152, 18, { sides: ['south', 'north', 'east', 'west'] }),
        T.brickPost,
      ),
      x,
      0,
      0,
    ),
    place(block([26, 10, 26], [232, 196, 140]), x, -152, 0),
  ]);
  const cloth = new QuadMesh(new Geometry([], []), T.cloths.later);
  const group = new Group().add(...posts, cloth);
  group.rotation.y = g.heading;
  return { group, cloth };
}

// A rock: a ring of uneven sides that narrows to a flat top.
/** @param {number} r @param {number} look */
function rock(r, look) {
  const sides = 6,
    tall = Math.trunc(r * [1.5, 1.1, 2][look % 3]);
  const ring = (/** @type {number} */ k, /** @type {number} */ size, /** @type {number} */ y) => {
    const [x, z] = fixedVector(Math.trunc((4096 * k) / sides) + look * 300, size);
    return [x, y, z];
  };
  const positions = Array.from({ length: sides }, (_, k) => [
    ring(k, r + (((k * 5 + look) % 3) - 1) * 4, 0),
    ring(k, Math.trunc(r * 0.6) + ((k * 7 + look) % 4), -tall + ((k * 3 + look) % 3) * 4),
  ]).flat();
  positions.push([0, -tall - 3, 0]);
  /** @type {Face[]} */
  const faces = Array.from({ length: sides }, (_, k) => {
    const n = (k + 1) % sides;
    const [x, z] = fixedVector(Math.trunc((4096 * (2 * k + 1)) / (2 * sides)) + look * 300, 64);
    return { idx: [n * 2 + 1, k * 2 + 1, k * 2, n * 2], normal: [x, -20, z] };
  });
  for (let k = 0; k < sides; k++)
    faces.push({ idx: [2 * sides, 2 * k + 1, 2 * ((k + 1) % sides) + 1], normal: [0, -1, 0] });
  const textures = faces.map((f) => (f.idx.length === 4 ? T.stone : null));
  return new QuadMesh(new Geometry(positions, faces), textures, { color: [196, 140, 100] });
}

/** @param {import('../sim/course.mjs').Thing} t */
function makeThing(t) {
  if (t.kind === 'palm') {
    const tall = 150 + t.look * 16;
    const tree = new QuadSprite(T.palm, Math.trunc((tall * 4) / 5), tall);
    tree.flipX = t.look === 1;
    return new Group().add(place(shadow(discGeometry(26, 6)), 18, 0, 10), tree);
  }
  const spot = place(
    shadow(discGeometry(t.r + 8, 6)),
    Math.trunc(t.r * 0.4),
    0,
    Math.trunc(t.r * 0.2),
  );
  return new Group().add(spot, rock(t.r, t.look));
}

// Dust devils mix with the planes behind them (sprite mix 1), not with other quads.
const DUST_BANK = 64;
const makeDevil = () =>
  new Group().add(
    shadow(discGeometry(22, 6)),
    new QuadSprite(T.devil, 70, 130, { bank: paletteCode(DUST_BANK, { mix: 1 }) }),
  );

const makePuff = () => new QuadSprite(T.puff, 20, 20, { mesh: true }, 'center');

export { makeSkiff, makeGate, makeThing, makeDevil, makePuff, wavingCloth, DUST_BANK };
