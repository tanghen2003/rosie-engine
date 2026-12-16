// Saffron Run: the bot finishes both laps without a bump, within the limits of the hardware
// on every frame, and the state hashes and the pictures are the same on every run and match
// test/expected.json (re-record with `node demos/saffron-run/test/replay.test.mjs --record`
// after a deliberate change). Also rewinds the console in the middle of a run.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GameHarness } from '@rosie-engine/core';
import { QuadConsole } from '@rosie-engine/quad';
import { SaffronRun, Screen } from '../src/game.mjs';
import { createBot } from './bot.mjs';
import { play } from './play.mjs';

const EXPECTED = new URL('expected.json', import.meta.url);

let most = 0;
const a = play(createBot(), {
  view: { check: true },
  each: (h, screen) => {
    const r = screen.report;
    assert.deepEqual(r?.found, [], `frame ${h.frame}`);
    most = Math.max(most, r?.commands ?? 0);
    if (h.state.phase !== 'done') assert.equal(h.state.skiff.bumps, 0, `frame ${h.frame}: a bump`);
  },
});
assert.ok(a.end?.done, 'the bot did not finish');
assert.ok(most > 150 && most < 1024, `${most} commands`);

// The recorded inputs alone rebuild the same run, frame for frame and pixel for pixel, also
// without the check.
const b = play(a.inputs);
const all = (/** @type {typeof a} */ r) => [r.frames, r.end, r.states, r.pictures, r.sound];
assert.deepEqual(all(b), all(a));

// Goes back to frame 600 from frame 900 and through JSON into a new session: the frames that
// follow are the same, whatever is on the two screens.
{
  const run = (/** @type {GameHarness<any, any, any, any>} */ h, to) => {
    while (h.frame < to) h.advance(a.inputs[h.frame]);
    return h.output.render().slice();
  };
  const h = new GameHarness(SaffronRun, new Screen(), 1);
  run(h, 600);
  const save = h.snapshot();
  const want = run(h, 900);
  h.rewindTo(save);
  assert.equal(h.frame, 600);
  assert.deepEqual(run(h, 900), want, 'after rewinding');
  const other = GameHarness.restore(SaffronRun, new Screen(), JSON.parse(JSON.stringify(save)));
  assert.deepEqual(run(other, 900), want, 'in a new session');
  assert.ok(h.output instanceof QuadConsole);
}

const hashes = { states: a.states, pictures: a.pictures, sound: a.sound };
const got = { frames: a.frames, runFrames: a.end.frames, ...hashes };
if (process.argv.includes('--record'))
  fs.writeFileSync(EXPECTED, JSON.stringify(got, null, 2) + '\n');
assert.deepEqual(got, JSON.parse(fs.readFileSync(EXPECTED, 'utf8')), 'differs from expected.json');
console.log(`PASS saffron-run replay: ${a.frames} frames, ${most} quads at most`);
