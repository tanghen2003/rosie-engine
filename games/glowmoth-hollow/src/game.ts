// Glowmoth Hollow as a GameModule: the sim and present layers joined.
//
//   content/  level, pixel art, font            (data; no logic)
//   sim/      state and rules                    (pure; integer maths; no I/O)
//   present/  state → render2d Stage             (reads state, draws)
//   host/     browser: clock, input, canvas, replay tools
import { FrameInput, GameModule } from '@rosie-engine/core';
import { Stage } from '@rosie-engine/render2d';
import {
  GameEvent,
  Snapshot,
  State,
  createState,
  restoreState,
  snapshotState,
} from './sim/state.js';
import { step } from './sim/step.js';
import { present } from './present/present.js';

type GlowmothModule = GameModule<State, GameEvent, Stage, FrameInput>;

const GlowmothHollow: GlowmothModule = {
  init: createState,
  step,
  present,
  snapshot: snapshotState,
  restore: (data) => restoreState(data as Snapshot),
};

export { GlowmothModule, GlowmothHollow };
