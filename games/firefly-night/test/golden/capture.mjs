// Records observable behaviour for fixed input tapes into golden.json: for every frame, the
// picture's hash, the frame's events, the music track and the music channels an effect
// silences. Run against a known-good build only (`npm run golden:firefly`); golden.test.mjs
// replays the tapes and compares. Observations do not depend on the shape of the state.
import fs from 'node:fs';
import { GameHarness, encodeTape, fnv32, recordBehavior } from '@rosie-engine/core';
import { NesConsole } from '@rosie-engine/nes';
import { FireflyNight, prepareConsole, SYSTEM_PALETTE } from '../../dist/index.js';
import { bot } from '../bot.mjs';

const newConsole = () => {
  const c = new NesConsole(SYSTEM_PALETTE);
  prepareConsole(c);
  return c;
};

function observe(tape) {
  return recordBehavior(FireflyNight, newConsole, tape.seed, tape.inputs, (c, events) =>
    [
      fnv32(c.render()),
      c.apu.music?.track ?? '-',
      c.apu.mutedChannels,
      ...events.map((e) => e.type),
    ].join(' '),
  );
}

// The bot plays a whole night with the hardware panel's switches changed on the way: the
// limit, the flicker modes, slowdown and the cartridge's VRAM. The pan into the morning
// starts with four nametables and ends with two, so both kinds of plane are recorded.
const SWITCHES = {
  900: ['flicker-rotate'],
  1500: ['limit-off'],
  2100: ['limit-on', 'flicker-off'],
  2700: ['flicker-alternate', 'slowdown-off'],
  3000: ['vram-horizontal'], // the garden scrolls with the right edge wrong
  3300: ['slowdown-on'],
  3900: ['vram-four'],
};
function botTape() {
  const h = new GameHarness(FireflyNight, newConsole(), 0x6e0);
  let left = -1;
  for (let f = 0; left !== 0; f++) {
    const input = bot(h.state, f);
    if (SWITCHES[f]) input.commands = SWITCHES[f];
    if (left === 120) input.commands = ['vram-two']; // halfway up the pan
    if (h.advance(input).some((e) => e.type === 'end')) left = 200; // the whole pan (160 frames) and the rest
    if (left > 0) left--;
  }
  return h.tape;
}

// A careless player: runs back and forth and jumps on a beat, so moths hit and the jar
// spills.
function wanderTape() {
  const inputs = [{ held: 0 }, { held: 8, edges: [{ button: 8, down: true }] }];
  for (let f = 0; f < 2400; f++) {
    const dir = f % 400 < 200 ? 128 : 64;
    const hop = f % 45 < 10 ? 1 : 0;
    const edges = f % 45 === 0 ? [{ button: 1, down: true }] : undefined;
    inputs.push(edges ? { held: dir | hop, edges } : { held: dir | hop });
  }
  return { seed: 7, inputs };
}

const CASES = [botTape, wanderTape];

export { observe, CASES };

if (process.argv[1]?.endsWith('capture.mjs')) {
  const runs = CASES.map((make) => {
    const tape = make();
    return { tape: encodeTape(tape), frames: observe(tape) };
  });
  fs.writeFileSync(new URL('./golden.json', import.meta.url), JSON.stringify({ runs }));
  console.log(
    `recorded ${runs.length} tapes (${runs.map((r) => r.frames.length).join(', ')} frames)`,
  );
}
