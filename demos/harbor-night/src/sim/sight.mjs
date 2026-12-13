// @ts-check
// Lines of sight on the map grid. A line is sampled every eighth of a cell; a sample in a
// blocking cell stops it. Walls and containers block always; crates, being low, block
// only when the one looked at keeps low. Water and floor never block.
import { ANGLE_UNITS, fixedAtan2, isqrt } from '@rosie-engine/core';
import { GUARD } from '../content/tuning.mjs';
import { LEVEL } from './level.mjs';

const STEP_SHIFT = 7; // sample spacing: 128 sub-units

/** @param {import('../content/map.mjs').TileKind | null} cell @param {boolean} low */
function blocks(cell, low) {
  if (!cell) return true;
  const h = cell.solid ? (cell.height ?? 0) : 0;
  return h > 0 && (low || h >= GUARD.tallSight);
}

// Cell tests for a line looked along at full height or kept low.
const TALL = (/** @type {import('../content/map.mjs').TileKind | null} */ c) => blocks(c, false);
const LOW = (/** @type {import('../content/map.mjs').TileKind | null} */ c) => blocks(c, true);

// Whether nothing blocks the straight line from (x0, y0) to (x1, y1).
/** @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {boolean} low */
const lineClear = (x0, y0, x1, y1, low) =>
  LEVEL.lineClear(x0, y0, x1, y1, low ? LOW : TALL, STEP_SHIFT);

// How far a ray from (x, y) at `angle` goes, up to `range`, before something blocks it.
/** @param {number} x @param {number} y @param {number} angle @param {number} range @param {boolean} low */
const rayLength = (x, y, angle, range, low) =>
  LEVEL.rayLength(x, y, angle, range, low ? LOW : TALL, STEP_SHIFT);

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

// The cell test for lines looked along at full height or kept low.
const blocker = (/** @type {boolean} */ low) => (low ? LOW : TALL);

export { blocks, blocker, lineClear, rayLength, angleDiff, distance, sightRange, canSee };
