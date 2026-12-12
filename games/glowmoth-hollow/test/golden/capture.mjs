// Records observable behaviour for fixed input tapes into golden.json: for every frame, the
// picture's hash and the frame's events. Run against a known-good build only
// (`npm run golden:glowmoth`); golden.test.mjs replays the tapes and compares. Observations
// do not depend on the shape of the game state.
import fs from 'node:fs';
import { GameHarness, encodeTape, fnv32, recordBehavior } from '@rosie-engine/core';
import { Stage } from '@rosie-engine/render2d';
import { STYLE_NES_LOOSE } from '@rosie-engine/nes/render2d';
import { GlowmothHollow } from '../../dist/index.js';
import { createBot } from '../bot.mjs';

const newStage = () => new Stage(256, 240, STYLE_NES_LOOSE);

function observe(tape) {
  return recordBehavior(GlowmothHollow, newStage, tape.seed, tape.inputs, (stage, events) =>
    [fnv32(stage.render()), ...events.map((e) => e.type)].join(' '),
  );
}

// The bot from the title to the door and back.
function botTape() {
  const h = new GameHarness(GlowmothHollow, newStage(), 0);
  const bot = createBot();
  for (let f = 0; f < 4000; f++) if (h.advance(bot(h.state)).some((e) => e.type === 'title')) break;
  return h.tape;
}
// A clumsy player: runs, hops at the wrong moments, turns back, and falls.
function wanderTape() {
  const inputs = [{ held: 0 }, { held: 8 }];
  for (let f = 0; f < 1200; f++) {
    const dir = f % 300 < 240 ? 128 : 64;
    const hop = f % 53 < 12 ? 1 : 0;
    inputs.push({ held: dir | hop });
  }
  return { seed: 0, inputs };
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
