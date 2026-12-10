// Records observable behaviour for fixed input tapes into golden.json: for every frame,
// observeSnesConsole (rendered pixels, events, music, sound effect). Run against a
// known-good build only (`npm run golden:saltwind`); golden.test.mjs replays the tapes and
// compares. Observations do not depend on the shape of the game state.
import fs from 'node:fs';
import { GameHarness, encodeTape, recordBehavior } from '@rosie-engine/core';
import { SnesConsole, observeSnesConsole } from '@rosie-engine/snes';
import { SaltwindSaga, prepareConsole } from '../../dist/index.js';
import { createBot } from '../bot.mjs';

function newConsole() {
  const c = new SnesConsole();
  prepareConsole(c);
  return c;
}

function observe(tape) {
  return recordBehavior(SaltwindSaga, newConsole, tape.seed, tape.inputs, (c, events) =>
    observeSnesConsole(
      c,
      events.map((e) => e.type),
    ),
  );
}

// The bot's input for the first `frames` frames from `seed` (village, field and battles).
function botTape(seed, frames) {
  const h = new GameHarness(SaltwindSaga, newConsole(), seed);
  const bot = createBot();
  for (let f = 0; f < frames; f++) h.advance(bot(h.state));
  return h.tape;
}

const CASES = [() => botTape(0x5a17, 3000), () => botTape(42, 3000)];

export { observe };

if (process.argv[1]?.endsWith('capture.mjs')) {
  const runs = CASES.map((make) => {
    const tape = make();
    return { tape: encodeTape(tape), frames: observe(tape) };
  });
  fs.writeFileSync(new URL('./golden.json', import.meta.url), JSON.stringify({ runs }));
  console.log(`recorded ${runs.length} tapes`);
}
