// @ts-check
// What shows who is watching: each guard's sight cone on the floor (its color is the
// guard's mode; its reach follows the player's stance and stops at what would hide the
// player), the searchlights' spots, suspicion bars over the guards' heads, the manifest
// and, once it is carried, the glowing exit gate.
import { fixedSin, fixedVector } from '@rosie-engine/core';
import { CELL, GUARD, LIGHT, SUB } from '../content/tuning.mjs';
import { MANIFEST } from '../content/guards.mjs';
import { LEVEL } from '../sim/level.mjs';
import { rayLength, sightRange } from '../sim/sight.mjs';
import { lightAt, PATHS } from '../sim/awareness.mjs';
import { rgb15 } from '../render3d/raster.mjs';

const CONE_RAYS = 10;
const CONE = {
  patrol: [60, 104, 168],
  look: [60, 104, 168],
  search: [216, 156, 40],
  scan: [216, 156, 40],
  chase: [232, 48, 40],
};
const LIGHT_COLOR = [64, 60, 40];
const wx = (/** @type {number} */ x) => Math.trunc(x / SUB);
const wz = (/** @type {number} */ y) => -Math.trunc(y / SUB);

/** @typedef {import('./view.mjs').View} View */
/** @typedef {import('../sim/state.mjs').State} State */

/** A guard's cone as a fan of floor triangles. @param {View} view */
function drawCone(view, /** @type {import('../sim/guards.mjs').Guard} */ g, p) {
  const range = sightRange(p),
    pts = [];
  for (let k = 0; k <= CONE_RAYS; k++) {
    const a = g.facing - GUARD.fov + Math.trunc((2 * GUARD.fov * k) / CONE_RAYS);
    const [dx, dy] = fixedVector(a, rayLength(g.x, g.y, a, range, p.crouch));
    pts.push([wx(g.x + dx), -1, wz(g.y + dy)]);
  }
  const apex = [wx(g.x), -1, wz(g.y)];
  for (let k = 0; k < CONE_RAYS; k++)
    view.floorTri([apex, pts[k], pts[k + 1]], 'blend', CONE[g.mode]);
}

// A round spot of light on the floor, as a fan of `n` triangles.
/** @param {View} view @param {number} x @param {number} y @param {number} r @param {number[]} color */
function spot(view, x, y, r, color, n = 12) {
  const c = [wx(x), -1, wz(y)];
  let prev = null;
  for (let k = 0; k <= n; k++) {
    const [dx, dy] = fixedVector(Math.trunc((4096 * k) / n), r);
    const q = [wx(x + dx), -1, wz(y + dy)];
    if (prev) view.floorTri([c, prev, q], 'add', color);
    prev = q;
  }
}

// The manifest: a small pale folder on the floor that bobs, with a faint glow under it.
/** @param {View} view @param {number} frame */
function drawManifest(view, frame) {
  const x = MANIFEST[0] * CELL + CELL / 2,
    z = -(MANIFEST[1] * CELL + CELL / 2),
    y = -6 - ((fixedSin(frame * 64) * 3) >> 16);
  spot(view, (x * SUB) | 0, -z * SUB, 20 * SUB, [40, 34, 12], 8);
  const box = [
    [x - 7, y - 3, z + 9],
    [x + 7, y - 3, z + 9],
    [x + 7, y - 3, z - 9],
    [x - 7, y - 3, z - 9],
  ];
  view.quad(box, [0, -1, 0], 'gouraud', [[236, 228, 196]], null, undefined);
  view.quad(
    [box[3], box[2], [x + 7, y, z - 9], [x - 7, y, z - 9]],
    [0, 0, -1],
    'gouraud',
    [[150, 140, 110]],
    null,
    undefined,
  );
}

// The exit gate pulses once the manifest is carried.
/** @param {View} view @param {number} frame */
function drawGate(view, frame) {
  const i = LEVEL.cells.findIndex((c) => c.exit),
    col = i % LEVEL.cols,
    row = Math.trunc(i / LEVEL.cols);
  const k = 24 + ((fixedSin(frame * 96) * 16) >> 16);
  spot(view, ((col << 1) + 1) * CELL * 8, ((row << 1) + 1) * CELL * 8, 30 * SUB, [k, k, k >> 2], 8);
}

/** Everything on the floor that shows watching. @param {View} view @param {State} s */
function drawWatch(view, s) {
  if (s.phase === 'title') return;
  for (const g of s.guards) drawCone(view, g, s.player);
  PATHS.forEach((_, i) => {
    const [x, y] = lightAt(i, s.runFrames);
    spot(view, x, y, LIGHT.radius, LIGHT_COLOR);
  });
  if (!s.manifest) drawManifest(view, s.frame);
  else drawGate(view, s.frame);
}

// Suspicion bars over the guards' heads, drawn on the finished picture.
/** @param {View} view @param {import('../render3d/raster.mjs').Framebuffer} fb @param {State} s */
function drawBars(view, fb, s) {
  if (s.phase !== 'play' && s.phase !== 'caught') return;
  for (const g of s.guards) {
    if (g.suspicion <= 0) continue;
    const q = view.project(wx(g.x), -76, wz(g.y));
    if (q.z < 0) continue;
    const full = g.mode === 'chase',
      w = full ? 16 : Math.max(1, Math.trunc((16 * g.suspicion) / GUARD.alarm));
    const color = full ? rgb15(240, 56, 40) : rgb15(240, 196, 72);
    for (let y = q.y - 1; y <= q.y + 2; y++)
      for (let x = q.x - 9; x <= q.x + 8; x++) {
        if (x < 0 || y < 0 || x >= fb.width || y >= fb.height) continue;
        const edge = y === q.y - 1 || y === q.y + 2 || x === q.x - 9 || x === q.x + 8;
        if (edge) fb.pixels[y * fb.width + x] = rgb15(8, 10, 20);
        else if (x - (q.x - 8) < w) fb.pixels[y * fb.width + x] = color;
      }
  }
}

export { drawWatch, drawBars };
