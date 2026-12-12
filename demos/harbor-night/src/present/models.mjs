// @ts-check
// People as rigid parts in the 32-bit style, one matrix each (no skinning). Legs and arms
// swing with the distance walked; crouching folds the legs. Two original figures:
// - the player: a dock hand in a navy work coat, grey trousers, a knitted cap and an
//   orange scarf;
// - the harbour watchmen: olive raincoats with a reflective band and peaked caps.
import { fixedSin } from '@rosie-engine/core';
import { apply, mul, rotation } from '../render3d/gte.mjs';
import { SUB } from '../content/tuning.mjs';

/** @typedef {{ size: number[], pivot: number[], drop: number, color: number[], swing: number }} Part */
// size: half width, height, half depth; pivot: the joint in model space (y up is negative);
// drop: how far below the pivot the part starts; swing: +1 / -1 leg or arm phase, 0 none.
/** @type {Part[]} */
const STAND = [
  { size: [4, 22, 4], pivot: [-5, -22, 0], drop: 0, color: [62, 64, 74], swing: 1 },
  { size: [4, 22, 4], pivot: [5, -22, 0], drop: 0, color: [62, 64, 74], swing: -1 },
  { size: [10, 20, 6], pivot: [0, -42, 0], drop: 0, color: [44, 58, 96], swing: 0 },
  { size: [3, 17, 3], pivot: [-13, -41, 0], drop: 0, color: [40, 52, 88], swing: -1 },
  { size: [3, 17, 3], pivot: [13, -41, 0], drop: 0, color: [40, 52, 88], swing: 1 },
  { size: [7, 3, 5], pivot: [0, -45, 0], drop: 0, color: [214, 118, 42], swing: 0 },
  { size: [5, 9, 5], pivot: [0, -54, 0], drop: 0, color: [206, 158, 124], swing: 0 },
  { size: [6, 4, 6], pivot: [0, -58, 0], drop: 0, color: [52, 54, 60], swing: 0 },
];
const parts = (/** @type {number[][]} */ c, cap = false) =>
  STAND.map((p, i) => ({ ...p, color: c[i], ...(cap && i === 7 ? { size: [8, 3, 8] } : {}) }));
const WATCHMAN = parts(
  [
    [48, 40, 34],
    [48, 40, 34],
    [78, 84, 60],
    [72, 78, 56],
    [72, 78, 56],
    [196, 204, 80],
    [196, 150, 118],
    [34, 38, 46],
  ],
  true,
);
const CROUCH_DROP = 12; // the body sinks this far; legs shorten to match

// Box corners and faces: faces as corner indexes with an outward normal (y down).
const CORNERS = [
  [-1, 0, -1],
  [1, 0, -1],
  [1, 0, 1],
  [-1, 0, 1],
  [-1, 1, -1],
  [1, 1, -1],
  [1, 1, 1],
  [-1, 1, 1],
];
const FACES = [
  { idx: [0, 1, 2, 3], n: [0, -1, 0], light: 128 },
  { idx: [3, 2, 6, 7], n: [0, 0, 1], light: 90 },
  { idx: [1, 0, 4, 5], n: [0, 0, -1], light: 104 },
  { idx: [2, 1, 5, 6], n: [1, 0, 0], light: 80 },
  { idx: [0, 3, 7, 4], n: [-1, 0, 0], light: 80 },
];

/** One part's quads. @param {import('./view.mjs').View} view */
function drawPart(view, /** @type {Part} */ part, /** @type {number[]} */ m, base, crouch, swing) {
  const legs = part.swing && part.pivot[1] === -22;
  const height = legs && crouch ? part.size[1] - CROUCH_DROP : part.size[1];
  const pivotY = part.pivot[1] + (crouch ? CROUCH_DROP : 0);
  const pm = part.swing ? mul(m, rotation(swing * part.swing, 0, 0)) : m;
  const at = apply(m, part.pivot[0], pivotY, part.pivot[2], [0, 0, 0]);
  const pts = CORNERS.map(([cx, cy, cz]) => {
    const p = apply(pm, cx * part.size[0], cy * height + part.drop, cz * part.size[2], [0, 0, 0]);
    return [p[0] + at[0] + base[0], p[1] + at[1] + base[1], p[2] + at[2] + base[2]];
  });
  for (const f of FACES) {
    const n = apply(pm, f.n[0] * 4096, f.n[1] * 4096, f.n[2] * 4096, [0, 0, 0]);
    const c = part.color.map((v) => (v * f.light) >> 7);
    view.quad(
      f.idx.map((i) => pts[i]),
      n,
      'gouraud',
      [c],
      null,
      undefined,
    );
  }
}

// A soft dark blob on the floor under the player, drawn with the floor.
function drawShadow(/** @type {import('./view.mjs').View} */ view, x, z) {
  const r = 16;
  view.quad(
    [
      [x - r, 0, z + r],
      [x + r, 0, z + r],
      [x + r, 0, z - r],
      [x - r, 0, z - r],
    ],
    [0, -1, 0],
    'flat',
    [[14, 16, 26]],
    null,
    undefined,
    true,
  );
}

// A figure at (x, y) in sub-units. stride: distance walked (drives the swing), or -1 when
// standing still.
/** @param {import('./view.mjs').View} view @param {Part[]} body */
function drawFigure(view, body, px, py, facing, stride, crouch) {
  const x = Math.trunc(px / SUB),
    z = -Math.trunc(py / SUB);
  // Model forward is +z; facing 0 is east, so turn a quarter more.
  const m = rotation(0, facing + 1024, 0);
  const swing = stride < 0 ? 0 : (fixedSin(stride * 5) * (crouch ? 180 : 360)) >> 16;
  drawShadow(view, x, z);
  for (const part of body) drawPart(view, part, m, [x, 0, z], crouch, swing);
}

/** @param {import('./view.mjs').View} view @param {import('../sim/player.mjs').Player} p */
function drawPlayer(view, p) {
  const moving = p.vx !== 0 || p.vy !== 0;
  drawFigure(view, STAND, p.x, p.y, p.facing, moving ? p.stride : -1, p.crouch);
}

// Watchmen swing their limbs from their position, so walking needs no extra state.
/** @param {import('./view.mjs').View} view @param {import('../sim/guards.mjs').Guard} g */
function drawGuard(view, g) {
  const walking = g.mode === 'patrol' || g.mode === 'search' || g.mode === 'chase';
  drawFigure(view, WATCHMAN, g.x, g.y, g.facing, walking ? (g.x + g.y) >> 2 : -1, false);
}

export { drawPlayer, drawGuard };
