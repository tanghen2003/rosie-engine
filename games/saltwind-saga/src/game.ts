// Saltwind Saga as a GameModule: the sim and present layers joined.
//
//   content/  numbers, maps, art, music, text   (data; no logic)
//   sim/      state and rules                    (pure; integer maths; no I/O)
//   present/  state → virtual SNES console       (reads state, writes the console)
//   host/     browser: clock, input, canvas, Web Audio, replay tools
import { FrameInput, GameModule } from '@rosie-engine/core';
import { SnesConsole } from '@rosie-engine/snes';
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

type SaltwindModule = GameModule<State, GameEvent, SnesConsole, FrameInput>;

const SaltwindSaga: SaltwindModule = {
  init: createState,
  step,
  present,
  snapshot: snapshotState,
  restore: (data) => restoreState(data as Snapshot),
};

export { SaltwindModule, SaltwindSaga };
