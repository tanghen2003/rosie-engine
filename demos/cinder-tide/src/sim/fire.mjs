// @ts-check
// Enemy bullets: fans aimed at the glider, rings, and moving them off the picture. Also
// explosions (blasts), which live in the state so a replay shows the same ones.
import { ANGLE_UNITS, fixedAtan2, fixedVector } from '@rosie-engine/core';
import { BULLET, SUB, VIEW } from '../content/tuning.mjs';

/** @typedef {import('./state.mjs').State} State */

// One bullet from (x, y) at an angle.
/** @param {State} s @param {number} x @param {number} y @param {number} angle @param {number} speed @param {number} c */
function shoot(s, x, y, angle, speed, c) {
  const [vx, vy] = fixedVector(angle, speed);
  s.bullets.push({ x, y, vx, vy, c });
}

// The angle from (x, y) to the glider.
/** @param {State} s @param {number} x @param {number} y */
const aimAt = (s, x, y) => fixedAtan2(s.player.y - y, s.player.x - x);

// n bullets fanned `spread` apart, centered on the glider.
/** @param {State} s @param {number} x @param {number} y @param {number} n @param {number} spread */
function fan(s, x, y, n, spread, speed = BULLET.speed, c = 0) {
  const a = aimAt(s, x, y);
  for (let i = 0; i < n; i++)
    shoot(s, x, y, a + Math.trunc(((2 * i - (n - 1)) * spread) / 2), speed, c);
}

// n bullets evenly round a circle, starting at angle a.
/** @param {State} s @param {number} x @param {number} y @param {number} n @param {number} a */
function ring(s, x, y, n, a, speed = BULLET.speed, c = 1) {
  for (let i = 0; i < n; i++) shoot(s, x, y, a + Math.trunc((i * ANGLE_UNITS) / n), speed, c);
}

const MARGIN = 8 * SUB;
/** @param {State} s */
function moveBullets(s) {
  s.bullets = s.bullets.filter((b) => {
    b.x += b.vx;
    b.y += b.vy;
    return (
      b.x > -MARGIN && b.y > -MARGIN && b.x < VIEW.w * SUB + MARGIN && b.y < VIEW.h * SUB + MARGIN
    );
  });
}

// An explosion of size 1 (small), 2 or 3 (large).
/** @param {State} s @param {number} x @param {number} y @param {number} size */
function blast(s, x, y, size) {
  s.blasts.push({ x, y, age: 0, size });
}

const blastLife = (/** @type {number} */ size) => 14 + size * 8;

/** @param {State} s */
function ageBlasts(s) {
  s.blasts = s.blasts.filter((b) => ++b.age < blastLife(b.size));
}

export { shoot, aimAt, fan, ring, moveBullets, blast, blastLife, ageBlasts };
