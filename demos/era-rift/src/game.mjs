// @ts-check
// Era Rift as a core GameModule: one state and one step, presented to three consoles.
import { initState, step } from './sim/rules.mjs';
import { EraScreen } from './present/screen.mjs';

/** @type {import('@rosie-engine/core').GameModule<import('./sim/rules.mjs').State, { type: 'hurt' }, EraScreen, import('@rosie-engine/core').FrameInput>} */
const EraRift = {
  init: initState,
  step,
  present: (s, _events, screen) => screen.present(s),
  snapshot: (s) => ({ ...s }),
  restore: (d) => ({ .../** @type {import('./sim/rules.mjs').State} */ (d) }),
};

export { EraRift, EraScreen };
