// @ts-check
// The camera target, in the state so every replay frames the same picture: it eases toward
// a point a little ahead of the player and stays clear of the map's edges.
import { CAMERA, CELL_SHIFT } from '../content/tuning.mjs';
import { LEVEL } from './level.mjs';

/** @param {number} v @param {number} lo @param {number} hi */
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** @param {import('./state.mjs').State} s */
function followCamera(s) {
  const p = s.player,
    w = LEVEL.cols << CELL_SHIFT,
    h = LEVEL.rows << CELL_SHIFT;
  const tx = clamp(p.x + p.vx * CAMERA.lead, CAMERA.marginX, w - CAMERA.marginX);
  const ty = clamp(p.y + p.vy * CAMERA.lead, CAMERA.marginTop, h - CAMERA.marginBottom);
  s.cam.x += (tx - s.cam.x) >> CAMERA.ease;
  s.cam.y += (ty - s.cam.y) >> CAMERA.ease;
}

export { followCamera };
