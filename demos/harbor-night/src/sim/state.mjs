// @ts-check
// The whole game state: plain integers, booleans and strings, so a snapshot is a copy and
// the state hash covers everything.
import { ANGLE_UNITS } from '@rosie-engine/core';
import { CELL_SHIFT } from '../content/tuning.mjs';
import { LEVEL } from './level.mjs';

/** @typedef {import('./player.mjs').Player} Player */
/** @typedef {'title' | 'play' | 'clear'} Phase */
/** @typedef {{ frame: number, phase: Phase, runFrames: number, player: Player, cam: { x: number, y: number } }} State */

const HALF = 1 << (CELL_SHIFT - 1);

/** @returns {Player} */
function startPlayer() {
  return {
    x: (LEVEL.start.col << CELL_SHIFT) + HALF,
    y: (LEVEL.start.row << CELL_SHIFT) + HALF,
    facing: (ANGLE_UNITS * 3) / 4, // facing north, into the harbour
    crouch: false,
    vx: 0,
    vy: 0,
    stride: 0,
  };
}

/** @returns {State} */
function initState() {
  const player = startPlayer();
  return { frame: 0, phase: 'title', runFrames: 0, player, cam: { x: player.x, y: player.y } };
}

/** @param {State} s */
const snapshotState = (s) => structuredClone(s);
/** @param {unknown} data @returns {State} */
const restoreState = (data) => structuredClone(/** @type {State} */ (data));

export { initState, startPlayer, snapshotState, restoreState };
