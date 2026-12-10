// Draws a state onto the console. Reads the state, never changes it.
import { NesConsole } from '@rosie-engine/nes';
import { SUB } from '../content/tuning.js';
import { Tower } from '../sim/tower.js';
import { GameEvent, State } from '../sim/state.js';
import { drawPlayfield } from './playfield.js';
import { drawOverlay } from './overlay.js';
import { drawSprites } from './sprites.js';
import { playEvents } from './audio.js';

function present(tower: Tower, s: State, events: readonly GameEvent[], c: NesConsole) {
  const camPx = Math.floor(s.camY / SUB);
  drawPlayfield(tower, c.ppu, s.levelSeed, camPx);
  drawOverlay(c.ppu, s, camPx);
  drawSprites(c.ppu, s, camPx);
  playEvents(c.apu, events);
}

export { present };
