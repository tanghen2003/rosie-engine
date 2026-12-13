// @ts-check
// The free camera: turns and tips with the d-pad (or the stick), walks forward, back and
// sideways, and slides along walls. The footprint is a square of side 2 * radius; movement
// is per axis, so walking into a wall at an angle still moves along it.
import { ANGLE_UNITS, AXIS_MAX, fixedVector } from '@rosie-engine/core';
import { WALK } from '../content/tuning.mjs';
import { PAD } from './pad.mjs';
import { LEVEL, solid } from './level.mjs';

/** @typedef {import('@rosie-engine/core').FrameInput} FrameInput */
/** @typedef {import('./state.mjs').Cam} Cam */

/** @param {number} v @param {number} lo @param {number} hi */
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Turn and walk amounts from -AXIS_MAX to AXIS_MAX: the stick if it is off center,
// otherwise the d-pad.
/** @param {FrameInput} input */
function wish(input) {
  const ax = input.axes?.[0] ?? 0,
    ay = input.axes?.[1] ?? 0;
  if (ax || ay) return [ax, -ay];
  return [PAD.axis(input, 'Left', 'Right') * AXIS_MAX, PAD.axis(input, 'Down', 'Up') * AXIS_MAX];
}

// A step of `len` sub-units at `angle` (0 north, a quarter turn east) in sim axes: x east,
// y south.
/** @param {number} angle @param {number} len */
function stepAt(angle, len) {
  const [north, east] = fixedVector(angle, len);
  return [east, -north];
}

/** @param {Cam} cam @param {FrameInput} input */
function moveCamera(cam, input) {
  const [turn, walk] = wish(input);
  cam.yaw = (cam.yaw + Math.trunc((turn * WALK.turn) / AXIS_MAX)) & (ANGLE_UNITS - 1);
  const tip = PAD.axis(input, 'LookUp', 'LookDown');
  cam.pitch = clamp(cam.pitch + tip * WALK.look, -WALK.pitchMax, WALK.pitchMax);
  const [fx, fy] = stepAt(cam.yaw, Math.trunc((walk * WALK.speed) / AXIS_MAX));
  const side = PAD.axis(input, 'StrafeL', 'StrafeR');
  const [sx, sy] = stepAt(cam.yaw + ANGLE_UNITS / 4, side * WALK.strafe);
  LEVEL.slide(cam, fx + sx, fy + sy, WALK.radius, solid);
}

export { moveCamera, stepAt };
