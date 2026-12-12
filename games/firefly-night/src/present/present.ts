// Draws a state onto the console. Reads the state, never changes it.
import { NesConsole } from '@rosie-engine/nes';
import { GameEvent, State } from '../sim/state.js';
import { drawWorld } from './world.js';
import { glowOf } from './glow.js';
import { drawField } from './field.js';
import { drawSprites } from './sprites.js';
import { playEvents } from './audio.js';

function present(s: State, events: readonly GameEvent[], c: NesConsole) {
  c.spriteLimit = s.settings.spriteLimit;
  drawWorld(c.ppu, s.camX, glowOf(s));
  drawField(c.ppu, s);
  drawSprites(c.ppu, s);
  playEvents(c.apu, events);
}

export { present };
