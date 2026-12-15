// @ts-check
// The one set of rules. It knows no era: the rift is a number it moves, and nothing that
// happens in the room depends on it, so crossing it can never change a jump or a hit.
import { fixedSin } from '@rosie-engine/core';
import { BLOCK, FOE, HURT, PLAYER, RIFT, ROOM, W } from '../content/room.mjs';
import { PAD } from './pad.mjs';

/** @typedef {{ t: number, x: number, y: number, vx: number, vy: number, face: number, walk: number, hurt: number, rift: number, mixed: boolean }} State */

const SUB = 256;

/** @returns {State} x, y: the player's foot point in 1/256 pixel. */
const initState = () => ({
  t: 0,
  x: 48 * SUB,
  y: 192 * SUB,
  vx: 0,
  vy: 0,
  face: 1,
  walk: 0,
  hurt: 0,
  rift: RIFT.start,
  mixed: false,
});

const solidAt = (/** @type {number} */ px, /** @type {number} */ py) =>
  px < 0 || px >= W || ROOM[Math.floor(py / BLOCK)]?.[Math.floor(px / BLOCK)] === '#';

// Whether the player's box, with its foot at pixel (px, py), touches anything solid. The
// box is smaller than a block and a half, so its corners and middle row are enough.
function blocked(/** @type {number} */ px, /** @type {number} */ py) {
  for (const y of [py - 1, py - (PLAYER.tall >> 1), py - PLAYER.tall])
    if (solidAt(px - PLAYER.half, y) || solidAt(px + PLAYER.half - 1, y)) return true;
  return false;
}

// Moves the player along one axis, a pixel at a time; true when something stopped it.
function slide(/** @type {State} */ s, /** @type {'x' | 'y'} */ axis, /** @type {number} */ v) {
  for (let left = Math.abs(v); left > 0; left -= SUB) {
    const to = s[axis] + Math.sign(v) * Math.min(left, SUB);
    const x = axis === 'x' ? to : s.x,
      y = axis === 'y' ? to : s.y;
    if (blocked(x >> 8, y >> 8)) return true;
    s[axis] = to;
  }
  return false;
}

const grounded = (/** @type {State} */ s) => s.vy >= 0 && blocked(s.x >> 8, (s.y >> 8) + 1);

// The foe's center in pixels, from the frame number alone.
const foeAt = (/** @type {State} */ s) => ({
  x: FOE.x + ((fixedSin((s.t * 9) & 4095) * FOE.spanX) >> 16),
  y: FOE.y + ((fixedSin((s.t * 31) & 4095) * FOE.spanY) >> 16),
});

function touchesFoe(/** @type {State} */ s) {
  const f = foeAt(s),
    x = s.x >> 8,
    y = s.y >> 8;
  return (
    Math.abs(f.x - x) < FOE.radius + PLAYER.half &&
    f.y + FOE.radius > y - PLAYER.tall &&
    f.y - FOE.radius < y
  );
}

// Walking and jumping from the buttons; letting go of Jump early cuts the jump short.
function control(
  /** @type {State} */ s,
  /** @type {import('@rosie-engine/core').FrameInput} */ input,
) {
  const dir = PAD.axis(input, 'Left', 'Right');
  s.vx = dir * PLAYER.run;
  if (dir) s.face = dir;
  if (PAD.pressed(input, 'Jump') && grounded(s)) s.vy = -PLAYER.jump;
  if (!PAD.held(input, 'Jump') && s.vy < -PLAYER.cut) s.vy = -PLAYER.cut;
}

/** @returns {{ type: 'hurt' }[]} */
function step(
  /** @type {State} */ s,
  /** @type {import('@rosie-engine/core').FrameInput} */ input,
) {
  s.t++;
  const rift = s.rift + RIFT.speed * PAD.axis(input, 'RiftLeft', 'RiftRight');
  s.rift = Math.max(RIFT.min, Math.min(RIFT.max, rift));
  if (PAD.pressed(input, 'Mix')) s.mixed = !s.mixed;
  if (s.hurt > 0) s.hurt--;
  if (s.hurt <= HURT.frames - HURT.stun) control(s, input);
  // Standing is no fall: gravity waits, and the foot rests on the block's top row.
  if (grounded(s)) {
    s.vy = 0;
    s.y &= ~(SUB - 1);
  } else s.vy = Math.min(PLAYER.fall, s.vy + PLAYER.gravity);
  if (slide(s, 'x', s.vx)) s.vx = 0;
  if (slide(s, 'y', s.vy)) s.vy = 0;
  s.walk = s.vx ? s.walk + 1 : 0;
  if (s.hurt || !touchesFoe(s)) return [];
  s.hurt = HURT.frames;
  s.vx = s.x >> 8 < foeAt(s).x ? -HURT.push : HURT.push;
  s.vy = -HURT.hop;
  return [{ type: 'hurt' }];
}

export { SUB, initState, step, solidAt, grounded, foeAt };
