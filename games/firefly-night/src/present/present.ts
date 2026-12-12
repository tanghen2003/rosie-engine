// Draws a state onto the console. Reads the state, never changes it.
import { NesConsole } from '@rosie-engine/nes';
import { GameEvent, State, Vram } from '../sim/state.js';
import { drawWorld } from './world.js';
import { drawField } from './field.js';
import { drawSprites } from './sprites.js';
import { playEvents } from './audio.js';

const MIRRORING = {
  [Vram.Vertical]: 'vertical',
  [Vram.Horizontal]: 'horizontal',
  [Vram.Four]: 'four',
} as const;

function present(s: State, events: readonly GameEvent[], c: NesConsole) {
  c.spriteLimit = s.settings.spriteLimit;
  c.ppu.mirroring = MIRRORING[s.settings.vram];
  drawWorld(c.ppu, s);
  drawField(c.ppu, s);
  drawSprites(c.ppu, s);
  playEvents(c.apu, events);
}

export { present };
