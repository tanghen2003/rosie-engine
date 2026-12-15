// @ts-check
// The whole game state: plain integers, booleans and strings, so a snapshot is a copy and
// the state hash covers everything.
import { RUN, SUB } from '../content/tuning.mjs';
import { TRAIL } from './course.mjs';

/** @typedef {'title' | 'ready' | 'run' | 'done' | 'lost'} Phase */
/**
 * @typedef {{ x: number, z: number, vx: number, vz: number, heading: number, speed: number,
 *   steer: number, wind: number, windy: boolean, spin: number, safe: number, bumps: number }} Skiff
 *   positions and speeds in sub-units; `steer` -16..16 eases toward what is held
 * @typedef {{ frame: number, phase: Phase, timer: number, runFrames: number, time: number,
 *   gate: number, skiff: Skiff, cam: number, wake: number[], best: number }} State
 *   `gate` counts those passed in all laps, `cam` is the camera's heading, `wake` the last
 *   places the skiff was as x, z, x, z ..., newest first, `best` the fastest run (0: none)
 */

const WAKE = 8; // places

/** @returns {Skiff} */
function startSkiff() {
  const { x, z, heading } = TRAIL[0];
  return {
    x: x * SUB,
    z: z * SUB,
    vx: 0,
    vz: 0,
    heading,
    speed: 0,
    steer: 0,
    wind: 0,
    windy: false,
    spin: 0,
    safe: 0,
    bumps: 0,
  };
}

// A run from the start: the skiff on the trail, the countdown on.
/** @param {State} s */
function newRun(s) {
  s.phase = 'ready';
  s.timer = RUN.ready;
  s.runFrames = 0;
  s.time = RUN.time;
  s.gate = 0;
  s.skiff = startSkiff();
  s.cam = s.skiff.heading;
  s.wake = Array.from({ length: WAKE }, () => [s.skiff.x, s.skiff.z]).flat();
}

/** @returns {State} */
function initState() {
  const s = /** @type {State} */ (/** @type {any} */ ({ frame: 0, best: 0 }));
  newRun(s);
  s.phase = 'title';
  return s;
}

/** @param {State} s */
const snapshotState = (s) => structuredClone(s);
/** @param {unknown} data @returns {State} */
const restoreState = (data) => structuredClone(/** @type {State} */ (data));

export { initState, newRun, snapshotState, restoreState };
