// @ts-check
// Draws one frame from the state: the harbour, the guards' cones and the lights on the
// floor, the people, then the bars and the screen text. Nothing here changes the state,
// so a replay draws the same pictures.
import { triangle, rgb15 } from '../render3d/raster.mjs';
import { View } from './view.mjs';
import { drawLevel } from './scene.mjs';
import { drawGuard, drawPlayer } from './models.mjs';
import { drawBars, drawWatch } from './watch.mjs';
import { drawHud } from './hud.mjs';

const SKY = rgb15(6, 8, 18);
const view = new View();

/**
 * @param {import('../sim/state.mjs').State} s
 * @param {readonly import('../sim/step.mjs').GameEvent[]} _events
 * @param {import('./screen.mjs').Screen} screen
 */
function present(s, _events, screen) {
  const fb = screen.fb;
  fb.clear(SKY);
  view.begin(s.cam.x, s.cam.y);
  drawLevel(view, s.frame);
  drawWatch(view, s);
  drawPlayer(view, s.player);
  for (const g of s.guards) drawGuard(view, g);
  for (const [mode, a, b, c, tex] of view.floor) triangle(fb, mode, a, b, c, tex);
  view.ot.draw(([mode, a, b, c, tex]) => triangle(fb, mode, a, b, c, tex));
  drawBars(view, fb, s);
  drawHud(fb, s);
}

export { present };
