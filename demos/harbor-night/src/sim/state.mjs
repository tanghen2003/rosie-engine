// @ts-check
// The whole game state: plain integers, booleans and strings, so a snapshot is a copy and
// the state hash covers everything.
import { ANGLE_UNITS } from '@rosie-engine/core';
import { CELL_SHIFT } from '../content/tuning.mjs';
import { LEVEL } from './level.mjs';
import { startGuards } from './guards.mjs';

/** @typedef {import('./player.mjs').Player} Player */
/** @typedef {import('./guards.mjs').Guard} Guard */
/** @typedef {'title' | 'play' | 'caught' | 'clear'} Phase */
/** @typedef {{ x: number, y: number, manifest: boolean, index: number }} Checkpoint */
/**
 * @typedef {{ frame: number, phase: Phase, timer: number, runFrames: number, player: Player,
 *   guards: Guard[], manifest: boolean, alarm: boolean, detections: number, caught: number,
 *   checkpoint: Checkpoint, cam: { x: number, y: number } }} State
 */

const HALF = 1 << (CELL_SHIFT - 1);

/** @returns {Player} */
function startPlayer(
  x = (LEVEL.start.col << CELL_SHIFT) + HALF,
  y = (LEVEL.start.row << CELL_SHIFT) + HALF,
) {
  return {
    x,
    y,
    facing: (ANGLE_UNITS * 3) / 4, // facing north, into the harbour
    crouch: false,
    vx: 0,
    vy: 0,
    stride: 0,
  };
}

// A run from the start: the player on the dock, guards at their first posts.
/** @param {State} s */
function newRun(s) {
  s.phase = 'play';
  s.timer = 0;
  s.runFrames = 0;
  s.player = startPlayer();
  s.guards = startGuards();
  s.manifest = false;
  s.alarm = false;
  s.detections = 0;
  s.caught = 0;
  s.checkpoint = { x: s.player.x, y: s.player.y, manifest: false, index: -1 };
}

// Back to the last checkpoint after being caught; the clock and the counts carry on.
/** @param {State} s */
function retry(s) {
  const cp = s.checkpoint;
  s.phase = 'play';
  s.player = startPlayer(cp.x, cp.y);
  s.guards = startGuards();
  s.manifest = cp.manifest;
  s.alarm = false;
}

/** @returns {State} */
function initState() {
  /** @type {State} */
  const s = /** @type {any} */ ({ frame: 0 });
  newRun(s);
  s.phase = 'title';
  s.cam = { x: s.player.x, y: s.player.y };
  return s;
}

/** @param {State} s */
const snapshotState = (s) => structuredClone(s);
/** @param {unknown} data @returns {State} */
const restoreState = (data) => structuredClone(/** @type {State} */ (data));

export { initState, newRun, retry, startPlayer, snapshotState, restoreState };
