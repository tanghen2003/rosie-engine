// @ts-check
// What shows who is watching: each guard's sight cone on the floor (its color is the
// guard's mode; its reach follows the player's stance and stops at what would hide the
// player), the searchlights' spots, suspicion bars over the guards' heads, the manifest
// and, once it is carried, the glowing exit gate.
import { fixedSin } from '@rosie-engine/core';
import { Group, Mesh, boxGeometry, discGeometry, fanGeometry, rgb15 } from '@rosie-engine/poly';
import { CELL, GUARD, LIGHT, SUB } from '../content/tuning.mjs';
import { GUARDS, MANIFEST } from '../content/guards.mjs';
import { LEVEL } from '../sim/level.mjs';
import { blocker, sightRange } from '../sim/sight.mjs';
import { lightAt, PATHS } from '../sim/awareness.mjs';

/** @typedef {import('../sim/state.mjs').State} State */

const CONE = {
  patrol: [60, 104, 168],
  look: [60, 104, 168],
  search: [216, 156, 40],
  scan: [216, 156, 40],
  chase: [232, 48, 40],
};
const wx = (/** @type {number} */ x) => Math.trunc(x / SUB);
const wz = (/** @type {number} */ y) => -Math.trunc(y / SUB);
/** @param {number} r @param {number[]} color @param {number} [n] */
const spot = (r, color, n = 12) =>
  new Mesh(discGeometry(r, n), { color, blending: 'add', ground: true });

const cones = GUARDS.map(
  () => new Mesh(fanGeometry([0, 0], []), { blending: 'blend', ground: true }),
);
const lights = PATHS.map(() => spot(wx(LIGHT.radius), [64, 60, 40]));
const manifest = new Group().add(
  spot(20, [40, 34, 12], 8),
  new Mesh(boxGeometry(14, 3, 18, { sides: ['top', 'south'] }), {
    color: [236, 228, 196],
    lit: false,
  }),
);
manifest.children[1].position.y = -6;
manifest.position.set(MANIFEST[0] * CELL + CELL / 2, 0, -(MANIFEST[1] * CELL + CELL / 2));
const exit = /** @type {{ col: number, row: number }} */ (LEVEL.find((c) => !!c.exit));
const gate = spot(30, [24, 24, 6], 8);
gate.position.set(exit.col * CELL + CELL / 2, 0, -(exit.row * CELL + CELL / 2));

// Everything on the floor that shows watching, in drawing order.
const watch = new Group().add(...cones, ...lights, manifest, gate);

/** Moves the cones, lights, manifest and gate to this frame. @param {State} s */
function updateWatch(s) {
  watch.visible = s.phase !== 'title';
  const p = s.player;
  s.guards.forEach((g, i) => {
    const pts = LEVEL.sightFan(g.x, g.y, g.facing, GUARD.fov, sightRange(p), 10, blocker(p.crouch));
    cones[i].geometry = fanGeometry(
      [wx(g.x), wz(g.y)],
      pts.map(([x, y]) => [wx(x), wz(y)]),
    );
    cones[i].material.color = CONE[g.mode];
  });
  lights.forEach((m, i) => {
    const [x, y] = lightAt(i, s.runFrames);
    m.position.set(wx(x), 0, wz(y));
  });
  manifest.visible = !s.manifest;
  manifest.children[1].position.y = -6 - ((fixedSin(s.frame * 64) * 3) >> 16);
  gate.visible = s.manifest;
  const k = 24 + ((fixedSin(s.frame * 96) * 16) >> 16);
  gate.material.color = [k, k, k >> 2];
}

// Suspicion bars over the guards' heads, drawn on the finished picture.
/**
 * @param {import('@rosie-engine/poly').PolyRenderer} renderer
 * @param {import('@rosie-engine/poly').Framebuffer15} fb @param {State} s
 */
function drawBars(renderer, fb, s) {
  if (s.phase !== 'play' && s.phase !== 'caught') return;
  for (const g of s.guards) {
    if (g.suspicion <= 0) continue;
    const q = renderer.project(wx(g.x), -76, wz(g.y));
    if (q.z < 0) continue;
    const full = g.mode === 'chase';
    fb.rect(q.x - 9, q.y - 1, 18, 4, rgb15(8, 10, 20));
    fb.rect(
      q.x - 8,
      q.y,
      full ? 16 : Math.max(1, Math.trunc((16 * g.suspicion) / GUARD.alarm)),
      2,
      full ? rgb15(240, 56, 40) : rgb15(240, 196, 72),
    );
  }
}

export { watch, updateWatch, drawBars };
