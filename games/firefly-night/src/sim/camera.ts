// The view: it keeps the child in the middle of the screen, within the garden's edges.
// Vertically it stays on the garden, except after a night, when it pans up into the
// morning sky and comes back down for the next night.
import { PLAYER, SCREEN, SUB, SUNRISE, WORLD } from '../content/tuning.js';
import { Phase, State } from './state.js';

function moveCamera(s: State) {
  const middle = Math.floor(s.player.x / SUB) + PLAYER.size / 2;
  s.camX = Math.max(0, Math.min(WORLD.width - SCREEN.width, middle - SCREEN.width / 2));
}

// Where the view is heading vertically: the morning sky after a night or while looking up.
function panTarget(s: State): number {
  return s.phase === Phase.Result || s.settings.lookUp ? -SUNRISE.height : 0;
}

function panCamera(s: State) {
  const target = panTarget(s);
  if (target < s.camY) s.camY = Math.max(target, s.camY - SUNRISE.up);
  else if (target > s.camY) s.camY = Math.min(target, s.camY + SUNRISE.down);
}

export { moveCamera, panCamera, panTarget };
