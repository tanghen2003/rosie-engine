// Firefly Night as a GameModule: the sim and present layers joined.
//
//   content/  numbers, art, sounds            (data; no logic)
//   sim/      state and rules                 (pure; integer maths; no I/O)
//   present/  state → virtual NES console     (reads state, writes the console)
//   host/     browser: clock, input, canvas, Web Audio, replay tools
import { FrameInput, GameModule } from '@rosie-engine/core';
import { NesConsole } from '@rosie-engine/nes';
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

type FireflyNightModule = GameModule<State, GameEvent, NesConsole, FrameInput>;

const FireflyNight: FireflyNightModule = {
  init: createState,
  step,
  present,
  snapshot: snapshotState,
  restore: (data) => restoreState(data as Snapshot),
};

export { FireflyNight, FireflyNightModule };
