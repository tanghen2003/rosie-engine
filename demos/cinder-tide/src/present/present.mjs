// @ts-check
// Draws one frame from the state: the backdrop, the actors, the mist over them, the HUD,
// then the bomb flash (added white) and the fades (fb.dim, once per step). Nothing here
// changes the state, so a replay draws the same pictures.
import { VIEW } from '../content/tuning.mjs';
import { drawBackdrop, drawMist } from './backdrop.mjs';
import { drawActors } from './actors.mjs';
import { drawHud } from './hud.mjs';
import { mix } from './draw.mjs';

/** @typedef {import('../sim/state.mjs').State} State */

// How many halvings of brightness: fading in at the start, out at the end of the tally.
/** @param {State} s */
function fadeSteps(s) {
  if (s.phase === 'play' && s.t < 32 && !s.bossDone) return 3 - (s.t >> 3);
  if ((s.phase === 'clear' || s.phase === 'over') && s.timer < 48) return (48 - s.timer) >> 4;
  return 0;
}

/**
 * @param {State} s
 * @param {readonly import('../sim/collide.mjs').GameEvent[]} _events
 * @param {import('./screen.mjs').Screen} screen
 */
function present(s, _events, screen) {
  const fb = screen.fb;
  drawBackdrop(fb, s.frame, s.t);
  if (s.phase !== 'title') drawActors(fb, s);
  drawMist(fb, s.frame);
  drawHud(fb, s);
  if (s.flash > 0) {
    const v = Math.min(255, s.flash * 10);
    mix(fb, 0, 0, VIEW.w, VIEW.h, [v, v, (v * 3) >> 2], 'add');
  }
  for (let k = fadeSteps(s); k > 0; k--) fb.dim();
}

export { present };
