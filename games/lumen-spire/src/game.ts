// Lumen Spire as a GameModule: the sim and present layers joined around one Tower.
//
//   content/  numbers, art, palettes          (data; no logic)
//   sim/      state and rules                 (pure; integer maths; no I/O)
//   present/  state → virtual NES console     (reads state, writes the console)
//   host/     browser: clock, input, canvas, Web Audio, replay tools
import { FrameInput, GameModule } from '@rosie-engine/core';
import { NesConsole } from '@rosie-engine/nes';
import { createTower } from './sim/tower.js';
import {
  GameEvent,
  Snapshot,
  State,
  createState,
  restoreState,
  snapshotState,
} from './sim/state.js';
import { spawnAhead } from './sim/objects.js';
import { step } from './sim/step.js';
import { present } from './present/present.js';

type LumenSpireModule = GameModule<State, GameEvent, NesConsole, FrameInput>;

// Each instance owns its tower cache, so instances share no state.
function createLumenSpire(): LumenSpireModule {
  const tower = createTower();
  return {
    init(seed) {
      const s = createState(seed);
      spawnAhead(tower, s);
      return s;
    },
    step: (s, input) => step(tower, s, input),
    present: (s, events, c) => present(tower, s, events, c),
    snapshot: snapshotState,
    restore: (data) => restoreState(data as Snapshot),
  };
}

const LumenSpire = createLumenSpire();

export { LumenSpireModule, createLumenSpire, LumenSpire };
