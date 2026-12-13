// Harbor Night's hardware panel and sound card, without a browser: the panel's switches
// change how frames are drawn but never the game (same state hashes), the hardware check
// reports each frame, the video memory view holds the picture and the textures, and the
// sound card's test tune hashes the same every time.
import assert from 'node:assert/strict';
import { GameHarness, fnv32 } from '@rosie-engine/core';
import { HarborNight, Screen } from '../src/game.mjs';
import { DEFAULT_VIEW } from '../src/present/screen.mjs';
import { vramReport, vramView } from '../src/present/vram.mjs';
import { tuneHash } from '../src/present/tune.mjs';
import { createBot } from './bot.mjs';

const FRAMES = 400;

// The bot's first frames with the given switches: state hashes and picture hashes.
/** @param {Partial<import('../src/present/screen.mjs').View>} view */
function run(view) {
  const screen = new Screen();
  Object.assign(screen.view, view);
  const h = new GameHarness(HarborNight, screen, 1),
    bot = createBot(),
    states = [],
    pictures = [];
  let worst = 0;
  for (let f = 0; f < FRAMES; f++) {
    h.advance(bot(h.state));
    states.push(h.hash());
    pictures.push(fnv32(new Uint8Array(screen.fb.pixels.buffer)));
    if (screen.report) worst = Math.max(worst, screen.report.primitives);
  }
  return { states, pictures, screen, worst };
}

const plain = run({});
eq(plain.screen.report, null, 'no report while the check is off');
const checked = run({ check: true });
assert.deepEqual(checked.pictures, plain.pictures, 'the check changes no pixel');
assert.ok(checked.worst > 100 && checked.worst < 3000, `worst frame ${checked.worst} primitives`);
assert.deepEqual(checked.screen.report?.found, [], 'the harbour keeps to the strict limits');
for (const view of [
  { quadSplit: 'hardware' },
  { near: 'clip' },
  { divide: 'table' },
  { fog: 'mix', check: true },
  { dither: false },
]) {
  const r = run(view);
  assert.deepEqual(r.states, plain.states, `${JSON.stringify(view)} changed the game`);
  // No face reaches the near plane in these frames, so that switch draws the same.
  if (!view.near)
    assert.notDeepEqual(r.pictures, plain.pictures, `${JSON.stringify(view)} changed no pixel`);
  if (view.fog === 'mix')
    assert.deepEqual(
      r.screen.report?.found.map((v) => v.rule),
      ['extensions'],
    );
}
eq(DEFAULT_VIEW.quadSplit, 'fan');

// Video memory: the picture at the top left, every texture placed.
const pic = vramView(plain.screen.fb);
eq(pic.length, 1024 * 512 * 4);
const c = plain.screen.fb.pixels[0];
eq(pic[0], ((c & 31) << 3) | ((c & 31) >> 2));
const r = vramReport();
eq([r.pictures, r.textures > 0, r.cluts > 0], [320 * 240 * 2, true, true]);

eq(tuneHash(), 'd620b517');
console.log('PASS harbor-night hardware panel and sound card');

/** @param {unknown} a @param {unknown} b @param {string} [m] */
function eq(a, b, m) {
  assert.deepEqual(a, b, m);
}
