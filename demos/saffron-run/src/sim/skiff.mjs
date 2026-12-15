// @ts-check
// The skiff: speed along its heading, a slide that closes on it, and what it runs into.
import { ANGLE_UNITS, AXIS_MAX, fixedCos, fixedSin, isqrt } from '@rosie-engine/core';
import { DEVIL, GATE, SKIFF, SUB, WORLD } from '../content/tuning.mjs';
import { TRAIL_HALF } from '../content/trail.mjs';
import { DEVIL_SPOTS, POSTS, THINGS, beside, fromTrail, gap, length } from './course.mjs';
import { PAD } from './pad.mjs';

/** @typedef {import('./state.mjs').Skiff} Skiff */
/** @typedef {import('@rosie-engine/core').FrameInput} FrameInput */

const SIZE = WORLD * SUB;
const SOLID = [...THINGS, ...POSTS];

// Where dust devil i is on a frame, in units.
/** @param {number} i @param {number} frame */
const devilAt = (i, frame) =>
  beside(DEVIL_SPOTS[i], (fixedSin(frame * DEVIL.pace + i * 1400) * DEVIL.sway) >> 16);

/** @param {Skiff} k @param {FrameInput} input */
function steer(k, input) {
  const stick = input.axes?.[0] ?? 0;
  const want = stick ? Math.trunc((stick * 16) / AXIS_MAX) : PAD.axis(input, 'Left', 'Right') * 16;
  k.steer += Math.max(-2, Math.min(2, want - k.steer));
  if (k.spin > 0) {
    k.spin--;
    // Whole turns in all, so it comes out facing the way it went in.
    k.heading += Math.trunc((2 * ANGLE_UNITS) / DEVIL.spin) + (k.spin < 32 ? 1 : 0);
  } else if (k.speed > 0) {
    // It turns less well when it barely moves.
    const turn = Math.min(SKIFF.turn, 6 + (k.speed >> 5));
    k.heading += Math.trunc((k.steer * turn) / 16);
  }
  k.heading &= ANGLE_UNITS - 1;
}

/** @param {Skiff} k @param {FrameInput} input */
function pushOn(k, input) {
  const go = PAD.held(input, 'Go') || PAD.held(input, 'Up');
  k.windy = k.wind > 0 && k.spin === 0 && PAD.held(input, 'Wind');
  if (k.windy) k.wind--;
  const onTrail = fromTrail(k.x >> 8, k.z >> 8) <= TRAIL_HALF;
  const top = k.windy ? SKIFF.wind : onTrail ? SKIFF.trail : SKIFF.sand;
  if (PAD.held(input, 'Down')) k.speed -= SKIFF.brake;
  else if (k.spin > 0) k.speed -= SKIFF.drag * 2;
  else if ((go || k.windy) && k.speed < top)
    k.speed = Math.min(top, k.speed + SKIFF.gain * (k.windy ? 2 : 1));
  else if (k.speed > top) k.speed = Math.max(top, k.speed - SKIFF.drag * 3);
  else if (!go) k.speed -= SKIFF.drag;
  k.speed = Math.max(0, k.speed);
}

// Puts the skiff out of the rocks, palms and posts, and takes speed for a bump. A glancing
// touch costs little. Says whether it bumped.
/** @param {Skiff} k */
function bump(k) {
  for (const t of SOLID) {
    const dx = gap(k.x, t.x * SUB, SIZE),
      dz = gap(k.z, t.z * SUB, SIZE);
    const reach = (SKIFF.radius + t.r) * SUB;
    if (Math.abs(dx) >= reach || Math.abs(dz) >= reach) continue;
    const d = Math.max(1, length(dx, dz));
    if (d >= reach) continue;
    k.x = (t.x * SUB + Math.trunc((dx * reach) / d)) & (SIZE - 1);
    k.z = (t.z * SUB + Math.trunc((dz * reach) / d)) & (SIZE - 1);
    // Speed into the thing, turned back at half strength.
    const into = -Math.trunc((k.vx * dx + k.vz * dz) / d);
    if (into <= 0) return false;
    k.vx += Math.trunc((((into * 3) >> 1) * dx) / d);
    k.vz += Math.trunc((((into * 3) >> 1) * dz) / d);
    k.speed = Math.max(0, Math.min(k.speed - into, isqrt(k.vx * k.vx + k.vz * k.vz)));
    if (into < SUB) return false;
    return true;
  }
  return false;
}

// Says whether a dust devil caught the skiff.
/** @param {Skiff} k @param {number} frame */
function caught(k, frame) {
  if (k.safe > 0) {
    k.safe--;
    return false;
  }
  const hit = DEVIL_SPOTS.some((_, i) => {
    const d = devilAt(i, frame);
    return length(gap(k.x >> 8, d.x), gap(k.z >> 8, d.z)) < DEVIL.radius + SKIFF.radius;
  });
  if (hit) {
    k.spin = DEVIL.spin;
    k.safe = DEVIL.spin + DEVIL.safe;
  }
  return hit;
}

// Whether the last move (from x0, z0) went through a gate the right way.
/** @param {Skiff} k @param {number} x0 @param {number} z0 @param {import('./course.mjs').Spot} g */
function through(k, x0, z0, g) {
  const s = fixedSin(g.heading) >> 4,
    c = fixedCos(g.heading) >> 4;
  const ahead = (/** @type {number} */ x, /** @type {number} */ z) =>
    (gap(x, g.x * SUB, SIZE) * s + gap(z, g.z * SUB, SIZE) * c) >> 12;
  const side = (gap(k.x, g.x * SUB, SIZE) * c - gap(k.z, g.z * SUB, SIZE) * s) >> 12;
  const was = ahead(x0, z0),
    is = ahead(k.x, k.z);
  return was < 0 && is >= 0 && is < WORLD * 32 && Math.abs(side) < GATE.half * SUB;
}

/** @param {Skiff} k @param {FrameInput} input */
function move(k, input) {
  steer(k, input);
  pushOn(k, input);
  // A spinning skiff keeps going the way it went.
  const s = k.spin > 0 ? 0 : fixedSin(k.heading) >> 4,
    c = k.spin > 0 ? 0 : fixedCos(k.heading) >> 4;
  if (k.spin > 0) {
    k.vx -= k.vx >> 5;
    k.vz -= k.vz >> 5;
  } else {
    k.vx += (((k.speed * s) >> 12) - k.vx) >> SKIFF.grip;
    k.vz += (((k.speed * c) >> 12) - k.vz) >> SKIFF.grip;
  }
  k.x = (k.x + k.vx) & (SIZE - 1);
  k.z = (k.z + k.vz) & (SIZE - 1);
}

export { move, bump, caught, through, devilAt };
