// @ts-check
// The player: reads the stick or the d-pad, turns toward the way it moves, and slides along
// walls. The footprint is a square of side 2 * radius; movement is per axis, so pushing
// into a wall at an angle still moves along it.
import { ANGLE_UNITS, AXIS_MAX, fixedAtan2, isqrt } from '@rosie-engine/core';
import { CELL_SHIFT, PLAYER } from '../content/tuning.mjs';
import { PAD } from './pad.mjs';
import { solidAt } from './level.mjs';

/** @typedef {import('@rosie-engine/core').FrameInput} FrameInput */
/** @typedef {{ x: number, y: number, facing: number, crouch: boolean, vx: number, vy: number, stride: number }} Player */

// The wanted direction as a vector up to AXIS_MAX long: the stick if it is off center,
// otherwise the d-pad.
/** @param {FrameInput} input */
function wish(input) {
  const ax = input.axes?.[0] ?? 0,
    ay = input.axes?.[1] ?? 0;
  if (ax || ay) return [ax, ay];
  return [PAD.axis(input, 'Left', 'Right') * AXIS_MAX, PAD.axis(input, 'Up', 'Down') * AXIS_MAX];
}

// Turns `from` toward `to` by at most `max` (angles in ANGLE_UNITS), the short way round.
/** @param {number} from @param {number} to @param {number} max */
function turnToward(from, to, max) {
  let d = (to - from) & (ANGLE_UNITS - 1);
  if (d >= ANGLE_UNITS / 2) d -= ANGLE_UNITS;
  const step = d > max ? max : d < -max ? -max : d;
  return (from + step) & (ANGLE_UNITS - 1);
}

// The column/row of a solid cell the footprint's leading edge would enter, or null. (Not
// -1: the row above the map is -1, and it is solid.)
/** @param {number} lead @param {number} from @param {number} to @param {boolean} alongX */
function blockedAt(lead, from, to, alongX) {
  const c = lead >> CELL_SHIFT;
  for (let k = from >> CELL_SHIFT; k <= (to - 1) >> CELL_SHIFT; k++)
    if (alongX ? solidAt(c, k) : solidAt(k, c)) return c;
  return null;
}

// Moves a square footprint of half side r by (dx, dy), stopping at solid cells.
/** @param {{ x: number, y: number }} p @param {number} dx @param {number} dy */
function slide(p, dx, dy, r = PLAYER.radius) {
  if (dx) {
    const nx = p.x + dx;
    const c = blockedAt(dx > 0 ? nx + r - 1 : nx - r, p.y - r, p.y + r, true);
    p.x = c === null ? nx : dx > 0 ? (c << CELL_SHIFT) - r : ((c + 1) << CELL_SHIFT) + r;
  }
  if (dy) {
    const ny = p.y + dy;
    const c = blockedAt(dy > 0 ? ny + r - 1 : ny - r, p.x - r, p.x + r, false);
    p.y = c === null ? ny : dy > 0 ? (c << CELL_SHIFT) - r : ((c + 1) << CELL_SHIFT) + r;
  }
}

/** @param {Player} p @param {FrameInput} input */
function movePlayer(p, input) {
  p.crouch = PAD.held(input, 'Crouch');
  const [wx, wy] = wish(input);
  const m = isqrt(wx * wx + wy * wy);
  if (m === 0) {
    p.vx = p.vy = 0;
    return;
  }
  const speed = p.crouch ? PLAYER.crouch : PLAYER.walk;
  const scale = m > AXIS_MAX ? m : AXIS_MAX;
  p.vx = Math.trunc((wx * speed) / scale);
  p.vy = Math.trunc((wy * speed) / scale);
  p.facing = turnToward(p.facing, fixedAtan2(wy, wx), PLAYER.turn);
  const x0 = p.x,
    y0 = p.y;
  slide(p, p.vx, p.vy);
  const mx = p.x - x0,
    my = p.y - y0;
  p.stride = (p.stride + isqrt(mx * mx + my * my)) & 0xffff;
}

export { movePlayer, turnToward, slide };
