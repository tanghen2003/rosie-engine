// @ts-check
// Draws one frame from the state, three.js style: the scene is built once (the harbour,
// what shows watching, the people); each frame moves its pieces from the state, aims the
// camera and renders. Nothing here changes the state, so a replay draws the same pictures.
import {
  Camera,
  HardwareCheck,
  POLY_LIMITS_STRICT,
  PolyRenderer,
  Scene,
  rgb15,
} from '@rosie-engine/poly';
import { level, updateWater } from './scene.mjs';
import { player, poseAll, watchmen } from './models.mjs';
import { drawBars, updateWatch, watch } from './watch.mjs';
import { drawHud } from './hud.mjs';
import { SUB } from '../content/tuning.mjs';

// A night harbour: dim blue ambient light, a cold moon high in the south, fog far off.
const scene = new Scene();
scene.background = rgb15(6, 8, 18);
scene.ambient = [54, 63, 72];
scene.lights = [{ direction: [0, -3, -1], color: [44, 51, 58] }];
scene.fog = { near: 560, far: 1200, color: [6, 8, 18] };
// Ground meshes draw in the order added: floors, then the cones and lights, then shadows.
scene.add(level, watch, player, ...watchmen);

const camera = new Camera({ focal: 256, near: 32 });
const renderer = new PolyRenderer();
const check = new HardwareCheck(POLY_LIMITS_STRICT);

/**
 * @param {import('../sim/state.mjs').State} s
 * @param {readonly import('../sim/step.mjs').GameEvent[]} _events
 * @param {import('./screen.mjs').Screen} screen
 */
function present(s, _events, screen) {
  const v = screen.view,
    fb = screen.fb;
  renderer.quadSplit = v.quadSplit;
  renderer.nearMode = v.near;
  renderer.divide = v.divide;
  /** @type {NonNullable<Scene['fog']>} */ (scene.fog).mode = v.fog;
  fb.dither = v.dither;
  if (v.check) check.begin(fb);
  updateWater(s.frame);
  updateWatch(s);
  poseAll(s);
  camera.orbit(Math.trunc(s.cam.x / SUB), 0, -Math.trunc(s.cam.y / SUB), 500, 660);
  renderer.render(scene, camera, fb);
  drawBars(renderer, fb, s);
  drawHud(fb, s);
  if (v.check) {
    const counts = { primitives: check.meter.primitives, fill: check.meter.weightedFill() };
    screen.report = { ...counts, found: check.end() };
  } else screen.report = null;
}

export { present };
