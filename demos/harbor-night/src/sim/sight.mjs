// @ts-check
// Lines of sight on the map grid. A line is sampled every eighth of a cell; a sample in a
// blocking cell stops it. Walls and containers block always; crates, being low, block
// only when the one looked at keeps low. Water and floor never block.
import { ANGLE_UNITS, fixedAtan2, fixedVector, isqrt } from '@rosie-engine/core';
import { GUARD } from '../content/tuning.mjs';
import { cellUnder } from './level.mjs';

const STEP_SHIFT = 7; // sample spacing: 128 sub-units

/** @param {import('../content/map.mjs').TileKind | null} cell @param {boolean} low */
function blocks(cell, low) {
  if (!cell) return true;
  const h = cell.solid ? (cell.height ?? 0) : 0;
  return h > 0 && (low || h >= GUARD.tallSight);
}

// Whether nothing blocks the straight line from (x0, y0) to (x1, y1).
/** @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {boolean} low */
function lineClear(x0, y0, x1, y1, low) {
  const dx = x1 - x0,
    dy = y1 - y0;
  const n = (Math.max(Math.abs(dx), Math.abs(dy)) >> STEP_SHIFT) + 1;
  for (let i = 1; i < n; i++)
    if (blocks(cellUnder(x0 + Math.trunc((dx * i) / n), y0 + Math.trunc((dy * i) / n)), low))
      return false;
  return true;
}

// How far a ray from (x, y) at `angle` goes, up to `range`, before something blocks it.
/** @param {number} x @param {number} y @param {number} angle @param {number} range @param {boolean} low */
function rayLength(x, y, angle, range, low) {
  const [dx, dy] = fixedVector(angle, range);
  const n = (range >> STEP_SHIFT) + 1;
  for (let i = 1; i <= n; i++)
    if (blocks(cellUnder(x + Math.trunc((dx * i) / n), y + Math.trunc((dy * i) / n)), low))
      return Math.trunc((range * (i - 1)) / n);
  return range;
}

// The signed difference b - a between two angles, -ANGLE_UNITS/2 .. ANGLE_UNITS/2.
/** @param {number} a @param {number} b */
function angleDiff(a, b) {
  const d = (b - a) & (ANGLE_UNITS - 1);
  return d >= ANGLE_UNITS / 2 ? d - ANGLE_UNITS : d;
}

/** @param {number} dx @param {number} dy */
const distance = (dx, dy) => isqrt(dx * dx + dy * dy);

// How far a guard can notice the player: shorter when the player keeps low.
/** @param {{ crouch: boolean }} p */
const sightRange = (p) => (p.crouch ? GUARD.rangeLow : GUARD.range);

// The distance at which guard g sees player p, or -1 when it does not.
/**
 * @param {{ x: number, y: number, facing: number }} g
 * @param {{ x: number, y: number, crouch: boolean }} p
 */
function canSee(g, p) {
  const dx = p.x - g.x,
    dy = p.y - g.y,
    d = distance(dx, dy);
  if (d > sightRange(p)) return -1;
  if (d > GUARD.radius && Math.abs(angleDiff(g.facing, fixedAtan2(dy, dx))) > GUARD.fov) return -1;
  return lineClear(g.x, g.y, p.x, p.y, p.crouch) ? d : -1;
}

export { blocks, lineClear, rayLength, angleDiff, distance, sightRange, canSee };
