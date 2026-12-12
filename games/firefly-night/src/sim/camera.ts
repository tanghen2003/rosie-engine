// The view: it keeps the child in the middle of the screen, within the garden's edges.
import { PLAYER, SCREEN, SUB, WORLD } from '../content/tuning.js';
import { State } from './state.js';

function moveCamera(s: State) {
  const middle = Math.floor(s.player.x / SUB) + PLAYER.size / 2;
  s.camX = Math.max(0, Math.min(WORLD.width - SCREEN.width, middle - SCREEN.width / 2));
}

export { moveCamera };
