// @ts-check
// Draws one frame from the state, three.js style: the gallery is built once; each frame
// every exhibit poses its pieces for its mode, the current exhibit's mode sets the
// renderer, lights and fog, and the view is drawn: whole, or in split view the current
// mode on the left and the next one on the right. Nothing here changes the state, so a
// replay draws the same pictures.
import { scene, AMBIENT, MOON, SKY } from './hall.mjs';
import { affineRoom, sortRoom, wobbleRoom } from './rooms-a.mjs';
import { ditherRoom, glassRoom, nearRoom } from './rooms-b.mjs';
import { paintingRoom, statueRoom, targetRoom } from './rooms-c.mjs';
import { aim, renderView } from './view.mjs';
import { drawHud } from './hud.mjs';
import { EXHIBITS } from '../content/exhibits.mjs';

const ROOMS = [
  affineRoom(),
  wobbleRoom(),
  sortRoom(),
  nearRoom(),
  ditherRoom(),
  glassRoom(),
  paintingRoom(),
  statueRoom(),
  targetRoom(),
];
scene.add(...ROOMS.map((r) => r.group));

const FULL = { x: 0, y: 0, w: 320, h: 240 };
const HALVES = [
  { x: 0, y: 0, w: 160, h: 240 },
  { x: 160, y: 0, w: 160, h: 240 },
];

// Poses every room (the current one in `mode`) and returns the current one's settings with
// the scene's light, fog and sky set from them.
/** @param {import('../sim/state.mjs').State} s @param {number} mode */
function configure(s, mode) {
  let cfg = {};
  ROOMS.forEach((r, i) => {
    const got = r.apply(i === s.exhibit ? mode : s.modes[i], s.frame);
    if (i === s.exhibit) cfg = got;
  });
  /** @type {import('./view.mjs').Settings} */
  const o = cfg;
  scene.lights = o.lights ?? MOON;
  scene.ambient = o.ambient ?? AMBIENT;
  scene.fog = o.fog ?? null;
  scene.background = o.background ?? SKY;
  return o;
}

/**
 * @param {import('../sim/state.mjs').State} s
 * @param {readonly import('../sim/step.mjs').GameEvent[]} _events
 * @param {import('./screen.mjs').Screen} screen
 */
function present(s, _events, screen) {
  const fb = screen.fb,
    eye = aim(s.cam),
    n = { back: 0, near: 0, off: 0 },
    mode = s.modes[s.exhibit],
    count = EXHIBITS[s.exhibit].modes.length;
  const views = s.split
    ? [
        [mode, HALVES[0]],
        [(mode + 1) % count, HALVES[1]],
      ]
    : [[mode, FULL]];
  fb.resetCounts(); // the views draw into viewports, which do not clear
  for (const [m, vp] of /** @type {[number, typeof FULL][]} */ (views)) {
    const o = configure(s, m);
    ROOMS[8].prepare?.(s.exhibit === 8 ? m : s.modes[8], s.frame, scene, eye);
    renderView(scene, o, fb, vp, n);
  }
  drawHud(fb, s, n);
}

export { present };
