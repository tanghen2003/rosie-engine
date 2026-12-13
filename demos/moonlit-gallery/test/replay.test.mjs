// Moonlit Gallery: the bot tours every exhibit and every mode. Checks that every exhibit
// and every mode was shown, that the visitor never stands in a wall, that the state hashes
// and the pictures are the same on every run and match test/expected.json (re-record with
// `node demos/moonlit-gallery/test/replay.test.mjs --record` after a deliberate change),
// and that replaying the recorded inputs gives the same hashes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GameHarness, fnv32 } from '@rosie-engine/core';
import { MoonlitGallery, Screen } from '../src/game.mjs';
import { EXHIBITS } from '../src/content/exhibits.mjs';
import { CELL_SHIFT, WALK } from '../src/content/tuning.mjs';
import { solidAt } from '../src/sim/level.mjs';
import { botInputs } from './bot.mjs';

const EXPECTED = new URL('expected.json', import.meta.url);

function footprintClear(c) {
  const r = WALK.radius;
  for (const [x, y] of [
    [c.x - r, c.y - r],
    [c.x + r - 1, c.y - r],
    [c.x - r, c.y + r - 1],
    [c.x + r - 1, c.y + r - 1],
  ])
    if (solidAt(x >> CELL_SHIFT, y >> CELL_SHIFT)) return false;
  return true;
}

// One session from a list of inputs: what was shown, and chains of state hashes and of
// pictures every 10 frames.
function play(inputs) {
  const screen = new Screen();
  const h = new GameHarness(MoonlitGallery, screen, 1);
  const seen = new Set();
  let states = '',
    pictures = '',
    splits = 0;
  const t0 = performance.now();
  for (const input of inputs) {
    const events = h.advance(input);
    const s = h.state;
    seen.add(`${s.exhibit}:${s.modes[s.exhibit]}`);
    splits += events.filter((e) => e.type === 'split' && e.on).length;
    assert.ok(footprintClear(s.cam), `frame ${h.frame}: the visitor is inside a wall`);
    if (h.frame % 10 === 0 || h.frame === inputs.length) {
      states = fnv32(new TextEncoder().encode(states + h.hash()));
      pictures = fnv32(
        new TextEncoder().encode(pictures + fnv32(new Uint8Array(screen.fb.pixels.buffer))),
      );
    }
  }
  return {
    frames: h.frame,
    seen,
    splits,
    states,
    pictures,
    end: h.state,
    ms: (performance.now() - t0) / h.frame,
  };
}

const inputs = botInputs();
const a = play(inputs);
EXHIBITS.forEach((ex, i) =>
  ex.modes.forEach((_, m) =>
    assert.ok(a.seen.has(`${i}:${m}`), `exhibit ${i + 1} mode ${m + 1} not shown`),
  ),
);
assert.equal(a.splits, EXHIBITS.length, 'split view once per exhibit');
assert.equal(a.end.exhibit, 0, 'Next past the last exhibit wraps to the first');

// The recorded inputs alone rebuild the same session, frame for frame and pixel for pixel.
const b = play(inputs);
assert.deepEqual(
  [b.frames, b.states, b.pictures],
  [a.frames, a.states, a.pictures],
  'the replay differs',
);

const got = { frames: a.frames, states: a.states, pictures: a.pictures };
if (process.argv.includes('--record'))
  fs.writeFileSync(EXPECTED, JSON.stringify(got, null, 2) + '\n');
assert.deepEqual(got, JSON.parse(fs.readFileSync(EXPECTED, 'utf8')), 'differs from expected.json');
console.log(
  `PASS moonlit-gallery replay: ${a.frames} frames, ${a.seen.size} exhibit modes shown, ${a.ms.toFixed(2)} ms/frame`,
);
