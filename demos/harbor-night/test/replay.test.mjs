// Harbor Night: the bot takes the manifest and leaves by the gate unseen. Checks that the
// player never stands in a solid cell, that the run ends at the exit with no alert, and that the state hashes and the
// pictures are the same on every run and match test/expected.json (re-record with
// `node demos/harbor-night/test/replay.test.mjs --record` after a deliberate change).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GameHarness, fnv32 } from '@rosie-engine/core';
import { HarborNight, Screen } from '../src/game.mjs';
import { GLYPHS } from '../src/content/font.mjs';
import { PLAYER, CELL_SHIFT } from '../src/content/tuning.mjs';
import { solidAt } from '../src/sim/level.mjs';
import { createBot } from './bot.mjs';

const EXPECTED = new URL('expected.json', import.meta.url);
const LIMIT = 12000;

// Every glyph is five rows of three.
for (const [ch, rows] of Object.entries(GLYPHS))
  assert.match(rows, /^([.#]{3} ){4}[.#]{3}$/, `glyph '${ch}'`);

function footprintClear(p) {
  const r = PLAYER.radius;
  for (const [x, y] of [
    [p.x - r, p.y - r],
    [p.x + r - 1, p.y - r],
    [p.x - r, p.y + r - 1],
    [p.x + r - 1, p.y + r - 1],
  ])
    if (solidAt(x >> CELL_SHIFT, y >> CELL_SHIFT)) return false;
  return true;
}

// One run, from the bot or from recorded inputs: the frame count, the exit event, and a
// chain of state hashes and of pictures every 10 frames.
function play(source) {
  const screen = new Screen();
  const h = new GameHarness(HarborNight, screen, 1);
  const inputs = [];
  let exit = null,
    states = '',
    pictures = '';
  const t0 = performance.now();
  while (!exit && h.frame < LIMIT) {
    const input = Array.isArray(source) ? source[h.frame] : source(h.state);
    if (!input) break;
    inputs.push(input);
    exit = h.advance(input).find((e) => e.type === 'exit') ?? null;
    assert.ok(footprintClear(h.state.player), `frame ${h.frame}: the player is inside a wall`);
    if (h.frame % 10 === 0 || exit) {
      states = fnv32(new TextEncoder().encode(states + h.hash()));
      pictures = fnv32(
        new TextEncoder().encode(pictures + fnv32(new Uint8Array(screen.fb.pixels.buffer))),
      );
    }
  }
  return {
    frames: h.frame,
    exit,
    states,
    pictures,
    inputs,
    ms: (performance.now() - t0) / h.frame,
  };
}

const bot = createBot();
const a = play(bot);
assert.ok(a.exit, `the bot did not reach the exit in ${LIMIT} frames (leg ${bot.leg()})`);
assert.equal(a.exit.detections, 0, 'the bot was noticed');

// The recorded inputs alone rebuild the same run, frame for frame and pixel for pixel.
const b = play(a.inputs);
assert.deepEqual(
  [b.frames, b.exit?.frames, b.states, b.pictures],
  [a.frames, a.exit.frames, a.states, a.pictures],
  'the replay differs from the run',
);

const got = {
  frames: a.frames,
  runFrames: a.exit.frames,
  states: a.states,
  pictures: a.pictures,
};
if (process.argv.includes('--record'))
  fs.writeFileSync(EXPECTED, JSON.stringify(got, null, 2) + '\n');
assert.deepEqual(got, JSON.parse(fs.readFileSync(EXPECTED, 'utf8')), 'differs from expected.json');
console.log(
  `PASS harbor-night replay: ${a.frames} frames, exit at run frame ${a.exit.frames}, ${a.ms.toFixed(2)} ms/frame`,
);
