// @ts-check
// Lantern Duel as a core GameModule: init, step and present, plus snapshots, so the
// harness can record, replay and verify it like the console games. The start is a seed
// for the CPU's choices.
import { initState, snapshotState, restoreState } from './sim/state.mjs';
import { step } from './sim/step.mjs';
import { present } from './present/present.mjs';
import { Screen } from './present/screen.mjs';

/** @type {import('@rosie-engine/core').GameModule<import('./sim/state.mjs').State, import('./sim/step.mjs').GameEvent, Screen, import('@rosie-engine/core').FrameInput>} */
const LanternDuel = {
  init: (seed) => initState(typeof seed === 'number' ? seed : 1),
  step,
  present,
  snapshot: snapshotState,
  restore: restoreState,
};

export { LanternDuel, Screen };
