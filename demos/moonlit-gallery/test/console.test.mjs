// Moonlit Gallery drawn through poly's GPU console (@rosie-engine/poly/console) instead of
// straight into a Framebuffer15: the bot's whole tour gives the same chain of pictures as
// test/expected.json, so the console path draws every exhibit pixel for pixel as the
// direct path does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GameHarness, fnv32 } from '@rosie-engine/core';
import { PolyConsole } from '@rosie-engine/poly/console';
import { MoonlitGallery } from '../src/game.mjs';
import { botInputs } from './bot.mjs';

const expected = JSON.parse(fs.readFileSync(new URL('expected.json', import.meta.url), 'utf8'));

// The demo's screen on the console: the presenter takes `fb` once a frame, which opens the
// picture in VRAM; `shown()` closes it and reads back what the display area shows.
class ConsoleScreen {
  width = 320;
  height = 240;
  pc = new PolyConsole();
  get fb() {
    return this.pc.begin();
  }
  shown() {
    this.pc.end();
    const d = this.pc.gpu.display;
    return this.pc.gpu.read(d.x, d.y, d.w, d.h).map((u) => u & 0x7fff);
  }
  render() {
    this.pc.end();
    return this.pc.render();
  }
}

const screen = new ConsoleScreen();
const h = new GameHarness(MoonlitGallery, screen, 1);
const inputs = botInputs();
let pictures = '';
for (const input of inputs) {
  h.advance(input);
  if (h.frame % 10 === 0 || h.frame === inputs.length)
    pictures = fnv32(
      new TextEncoder().encode(pictures + fnv32(new Uint8Array(screen.shown().buffer))),
    );
}
assert.equal(h.frame, expected.frames);
assert.equal(pictures, expected.pictures, 'the console path draws other pixels');
console.log(
  `PASS moonlit-gallery console: ${h.frame} frames, the same pictures as the direct path`,
);
