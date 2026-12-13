// @ts-check
// The whole state: plain integers and booleans, so a snapshot is a copy and the state hash
// covers everything. The camera is the visitor; `modes` holds each exhibit's mode.
import { EXHIBITS } from '../content/exhibits.mjs';
import { poseOf } from './level.mjs';

/** @typedef {{ x: number, y: number, yaw: number, pitch: number }} Cam */
/** @typedef {{ frame: number, exhibit: number, modes: number[], split: boolean, cam: Cam }} State */

// Puts the camera where exhibit i shows best and makes it the current exhibit.
/** @param {State} s @param {number} i */
function jumpTo(s, i) {
  s.exhibit = i;
  s.cam = poseOf(i);
}

/** @returns {State} */
function initState() {
  /** @type {State} */
  const s = { frame: 0, exhibit: 0, modes: EXHIBITS.map(() => 0), split: false, cam: poseOf(0) };
  jumpTo(s, 0);
  return s;
}

/** @param {State} s */
const snapshotState = (s) => structuredClone(s);
/** @param {unknown} data @returns {State} */
const restoreState = (data) => structuredClone(/** @type {State} */ (data));

export { initState, jumpTo, snapshotState, restoreState };
