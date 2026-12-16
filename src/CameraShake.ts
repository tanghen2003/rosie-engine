// Camera shake as plain data for the game's state. It stays apart from the camera's own
// position, so following is not disturbed, and it uses a fixed pattern instead of the
// game's random numbers, so adding a shake changes nothing else in a replay.
//
//   init:    state.shake = cameraShake();
//   step:    stepShake(state.shake); if (landed) startShake(state.shake, 4, 20);
//   present: const o = shakeOffset(state.shake);
//            stage.view(state.camera.x + o.x, state.camera.y + o.y);
//
// The offset may take the view a few pixels outside the camera's bounds.
import { checkInt } from './Box2d.js';

// `power` pixels at the start, fading to nothing over `frames`; `left` frames remain.
type CameraShake = { power: number; frames: number; left: number };

// Directions, one per frame: opposite ones follow each other, so the picture jolts.
const PATTERN: readonly (readonly [number, number])[] = [
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [0, 1],
  [0, -1],
  [1, 0],
  [-1, 0],
];

function cameraShake(): CameraShake {
  return { power: 0, frames: 0, left: 0 };
}

// The size of the offset now, in pixels, rounded up so every frame of a shake moves.
const strength = (s: Readonly<CameraShake>) =>
  s.left > 0 ? Math.ceil((s.power * s.left) / s.frames) : 0;

// Starts a shake. One weaker than what is left of the current shake is ignored.
function startShake(s: CameraShake, power: number, frames: number): void {
  checkInt(power, 'shake power', 1, 1024);
  checkInt(frames, 'shake frames', 1, 1 << 16);
  if (power < strength(s)) return;
  s.power = power;
  s.frames = s.left = frames;
}

// One frame passes.
function stepShake(s: CameraShake): void {
  if (s.left > 0) s.left--;
}

// What to add to the view position this frame; (0, 0) when there is no shake.
function shakeOffset(s: Readonly<CameraShake>): { x: number; y: number } {
  const n = strength(s);
  if (n === 0) return { x: 0, y: 0 };
  const [dx, dy] = PATTERN[(s.frames - s.left) % PATTERN.length]!;
  return { x: dx * n + 0, y: dy * n + 0 }; // + 0: never -0
}

export { CameraShake, cameraShake, startShake, stepShake, shakeOffset };
