// The view: follows the climber up (never down) and, once the climb starts, rises on its
// own, faster the higher the best height. Whatever it leaves below is the darkness.
import { CAMERA, SCREEN, PLAYER } from '../content/tuning.js';
import { TILE } from './tower.js';
import { PX, State } from './state.js';

const DARK_DEPTH = SCREEN.darkLine - SCREEN.viewTop; // playfield px above the darkness

function riseSpeed(s: State): number {
  if (!s.scrolling) return 0;
  return Math.min(
    CAMERA.maxSpeed,
    CAMERA.baseSpeed + Math.floor((s.height * TILE) / CAMERA.pixelsPerSpeedStep),
  );
}

function moveCamera(s: State) {
  if (!s.scrolling) s.scrolling = s.height >= CAMERA.scrollFromHeight;
  const speed = riseSpeed(s);
  const target = s.player.y - PX(CAMERA.followOffset);
  if (target < s.camY)
    s.camY = Math.max(target, s.camY - Math.max(speed, (s.camY - target) >> CAMERA.easeShift));
  else s.camY -= speed;
}

// Has the climber sunk into the darkness (or, before scrolling, off the bottom)?
function swallowed(s: State): boolean {
  const limit = s.scrolling ? DARK_DEPTH : SCREEN.viewHeight;
  return s.player.y - PX(PLAYER.height / 2) > s.camY + PX(limit);
}

export { DARK_DEPTH, riseSpeed, moveCamera, swallowed };
