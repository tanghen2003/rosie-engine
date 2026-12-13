// Cinder Tide: the bot flies the stage from the title to the stage clear. Checks that the
// glider stays inside the play area, that the run ends with the Tidewarden beaten, and
// that the state hashes and the pictures are the same on every run and match
// test/expected.json (re-record with `node demos/cinder-tide/test/replay.test.mjs
// --record` after a deliberate change).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GameHarness, fnv32 } from '@rosie-engine/core';
import { CinderTide, Screen } from '../src/game.mjs';
import { SUB, VIEW } from '../src/content/tuning.mjs';
import { createBot } from './bot.mjs';

const EXPECTED = new URL('expected.json', import.meta.url);
const LIMIT = 12000;

const inside = (p) =>
  p.x >= VIEW.left * SUB &&
  p.x <= VIEW.right * SUB &&
  p.y >= VIEW.top * SUB &&
  p.y <= VIEW.bottom * SUB;

// One run, from the bot or from recorded inputs: the frame count, the end event, and a
// chain of state hashes and of pictures every 10 frames.
function play(source) {
  const screen = new Screen();
  const h = new GameHarness(CinderTide, screen, 1);
  const inputs = [];
  let end = null,
    states = '',
    pictures = '',
    bosses = 0;
  const t0 = performance.now();
  while (!end && h.frame < LIMIT) {
    const input = Array.isArray(source) ? source[h.frame] : source(h.state);
    if (!input) break;
    inputs.push(input);
    const events = h.advance(input);
    end = events.find((e) => e.type === 'clear' || e.type === 'over') ?? null;
    bosses += events.filter((e) => e.type === 'boss').length;
    assert.ok(inside(h.state.player), `frame ${h.frame}: the glider left the play area`);
    if (h.frame % 10 === 0 || end) {
      states = fnv32(new TextEncoder().encode(states + h.hash()));
      pictures = fnv32(
        new TextEncoder().encode(pictures + fnv32(new Uint8Array(screen.fb.pixels.buffer))),
      );
    }
  }
  return {
    frames: h.frame,
    end,
    states,
    pictures,
    inputs,
    bosses,
    ms: (performance.now() - t0) / h.frame,
  };
}

const a = play(createBot());
assert.ok(a.end, `the run did not end in ${LIMIT} frames`);
assert.equal(a.end.type, 'clear', 'the bot did not clear the stage');
assert.equal(a.bosses, 2, 'both bosses came');

// The recorded inputs alone rebuild the same run, frame for frame and pixel for pixel.
const b = play(a.inputs);
assert.deepEqual(
  [b.frames, b.end?.score, b.states, b.pictures],
  [a.frames, a.end.score, a.states, a.pictures],
  'the replay differs from the run',
);

const got = {
  frames: a.frames,
  score: a.end.score,
  continues: a.end.continues,
  states: a.states,
  pictures: a.pictures,
};
if (process.argv.includes('--record'))
  fs.writeFileSync(EXPECTED, JSON.stringify(got, null, 2) + '\n');
assert.deepEqual(got, JSON.parse(fs.readFileSync(EXPECTED, 'utf8')), 'differs from expected.json');
console.log(
  `PASS cinder-tide replay: ${a.frames} frames, stage clear with ${a.end.score} points, ${a.end.continues} continues, ${a.ms.toFixed(2)} ms/frame`,
);
