// @ts-check
// Draws one frame from the state, three.js style: the scene is built once (the court, the
// two figures, shadows, shots and sparks); each frame poses the figures from their moves,
// moves the effects, aims the camera at the fighters and renders. The camera follows their
// midpoint, pulls back as they part and rises with a jump. Nothing here changes the state.
import { Camera, PolyRenderer, Scene, rgb15 } from '@rosie-engine/poly';
import { FIGHTERS } from '../content/fighters.mjs';
import { ARENA, SUB } from '../content/tuning.mjs';
import { arena } from './arena.mjs';
import { buildFigure, poseFigure } from './figure.mjs';
import { effects, shadowLayer, updateEffects } from './effects.mjs';
import { drawHud } from './hud.mjs';

// A night court: dim violet ambient light, a warm key light from the front left (the
// lanterns), a cool rim light from behind and a low warm bounce; fog mixed in far off.
const scene = new Scene();
scene.background = rgb15(18, 14, 36);
scene.ambient = [52, 46, 64];
scene.lights = [
  { direction: [-2, -3, -3], color: [150, 118, 86] },
  { direction: [3, -2, 4], color: [56, 76, 130] },
  { direction: [1, 2, -2], color: [40, 26, 18] },
];
scene.fog = { near: 560, far: 1300, color: [18, 14, 36], mode: /** @type {'mix'} */ ('mix') };

const figures = FIGHTERS.map(buildFigure);
// The floor first, then the shadows on it (both ground), then the rest by depth.
scene.add(arena, shadowLayer, ...figures, effects);

const camera = new Camera({ focal: 256, near: 24 });
const renderer = new PolyRenderer({ near: 'clip' });

/** Aims the camera at the fighters. @param {import('../sim/state.mjs').State} s */
function aim(s) {
  const [a, b] = s.fighters;
  const gap = Math.abs(a.x - b.x) / SUB,
    lift = Math.max(a.y, b.y) / SUB;
  const reach = ARENA.half - 120;
  const mid = Math.max(-reach, Math.min(reach, Math.trunc((a.x + b.x) / (2 * SUB))));
  const dist = Math.max(250, Math.min(420, 190 + Math.trunc((gap * 3) / 4))) + (lift >> 1);
  camera.orbit(mid, -52 - Math.trunc((lift * 2) / 3), 0, dist, 110);
}

/**
 * @param {import('../sim/state.mjs').State} s
 * @param {readonly import('../sim/step.mjs').GameEvent[]} _events
 * @param {import('./screen.mjs').Screen} screen
 */
function present(s, _events, screen) {
  s.fighters.forEach((f, i) => poseFigure(figures[i], f, i, s.frame));
  updateEffects(s);
  aim(s);
  renderer.render(scene, camera, screen.fb);
  drawHud(screen.fb, s);
}

export { present };
