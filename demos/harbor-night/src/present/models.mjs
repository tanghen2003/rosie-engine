// @ts-check
// People as rigid parts in the 32-bit style: each part is a box mesh hung from its joint
// in a Group (no skinning). Legs and arms swing about their joints with the distance
// walked; a crouch lowers the body and shortens the legs. Two original figures:
// - the player: a dock hand in a navy work coat, grey trousers, a knitted cap and an
//   orange scarf;
// - the harbour watchmen: olive raincoats with a reflective band and peaked caps.
import { fixedSin } from '@rosie-engine/core';
import { Group, Mesh, ONE, boxGeometry, discGeometry } from '@rosie-engine/poly';
import { SUB } from '../content/tuning.mjs';
import { GUARDS } from '../content/guards.mjs';

// size: width, height (down from the joint), depth; joint: where it hangs, in model space
// (y up is negative); swing: +1 / -1 leg or arm phase; legs fold in a crouch.
const STAND = [
  { size: [8, 22, 8], joint: [-5, -22, 0], color: [62, 64, 74], swing: 1, leg: true },
  { size: [8, 22, 8], joint: [5, -22, 0], color: [62, 64, 74], swing: -1, leg: true },
  { size: [20, 20, 12], joint: [0, -42, 0], color: [44, 58, 96] },
  { size: [6, 17, 6], joint: [-13, -41, 0], color: [40, 52, 88], swing: -1 },
  { size: [6, 17, 6], joint: [13, -41, 0], color: [40, 52, 88], swing: 1 },
  { size: [14, 3, 10], joint: [0, -45, 0], color: [214, 118, 42] },
  { size: [10, 9, 10], joint: [0, -54, 0], color: [206, 158, 124] },
  { size: [12, 4, 12], joint: [0, -58, 0], color: [52, 54, 60] },
];
const WATCHMAN = [
  [48, 40, 34],
  [48, 40, 34],
  [78, 84, 60],
  [72, 78, 56],
  [72, 78, 56],
  [196, 204, 80],
  [196, 150, 118],
  [34, 38, 46],
].map((color, i) => ({ ...STAND[i], color, ...(i === 7 ? { size: [16, 3, 16] } : {}) }));
const CROUCH_DROP = 12; // the body sinks this far; legs shorten to match
const SHADOW = discGeometry(16, 8);

/** @typedef {Group & { parts: { mesh: Mesh, swing: number, leg: boolean, joint: number[], height: number }[] }} Figure */

/** A figure's meshes, built once. @param {typeof STAND} body @returns {Figure} */
function figure(body) {
  const fig = /** @type {Figure} */ (new Group());
  fig.add(new Mesh(SHADOW, { color: [14, 16, 26], lit: false, ground: true }));
  fig.parts = body.map((p) => {
    const mesh = new Mesh(
      boxGeometry(p.size[0], p.size[1], p.size[2], {
        origin: 'top',
        sides: ['top', 'north', 'south', 'east', 'west'],
      }),
      { color: p.color },
    );
    fig.add(mesh);
    return { mesh, swing: p.swing ?? 0, leg: !!p.leg, joint: p.joint, height: p.size[1] };
  });
  return fig;
}

/**
 * Stands a figure at (px, py) in sub-units. stride: distance walked (drives the swing), or
 * -1 when standing still.
 * @param {Figure} fig @param {number} px @param {number} py @param {number} facing
 * @param {number} stride @param {boolean} crouch
 */
function pose(fig, px, py, facing, stride, crouch) {
  fig.position.set(Math.trunc(px / SUB), 0, -Math.trunc(py / SUB));
  fig.rotation.y = facing + 1024; // model forward is +z; facing 0 is east
  const swing = stride < 0 ? 0 : (fixedSin(stride * 5) * (crouch ? 180 : 360)) >> 16;
  const drop = crouch ? CROUCH_DROP : 0;
  for (const p of fig.parts) {
    p.mesh.position.set(p.joint[0], p.joint[1] + drop, p.joint[2]);
    p.mesh.rotation.x = swing * p.swing;
    p.mesh.scale.y = p.leg && crouch ? Math.trunc((ONE * (p.height - drop)) / p.height) : ONE;
  }
}

const player = figure(STAND);
const watchmen = GUARDS.map(() => figure(WATCHMAN));

/** @param {import('../sim/state.mjs').State} s */
function poseAll(s) {
  const p = s.player;
  pose(player, p.x, p.y, p.facing, p.vx || p.vy ? p.stride : -1, p.crouch);
  s.guards.forEach((g, i) => {
    // Watchmen swing their limbs from their position, so walking needs no extra state.
    const walking = g.mode === 'patrol' || g.mode === 'search' || g.mode === 'chase';
    pose(watchmen[i], g.x, g.y, g.facing, walking ? (g.x + g.y) >> 2 : -1, false);
  });
}

export { player, watchmen, poseAll };
