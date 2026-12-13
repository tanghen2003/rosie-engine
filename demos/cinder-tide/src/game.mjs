// @ts-check
// Cinder Tide as a core GameModule: init, step and present, plus snapshots, so the
// harness can record, replay and verify it like the console games.
import { initState, snapshotState, restoreState } from './sim/state.mjs';
import { step } from './sim/step.mjs';
import { present } from './present/present.mjs';
import { Screen } from './present/screen.mjs';

/** @type {import('@rosie-engine/core').GameModule<import('./sim/state.mjs').State, import('./sim/collide.mjs').GameEvent, Screen, import('@rosie-engine/core').FrameInput>} */
const CinderTide = {
  init: (seed) => initState(seed),
  step,
  present,
  snapshot: snapshotState,
  restore: restoreState,
};

export { CinderTide, Screen };
