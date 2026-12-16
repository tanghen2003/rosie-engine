// Saffron Run's sound: every tune is whole bars, each phase has its music, events and the
// wind are heard, and going back to a frame brings back its sound. (The whole run's sound is
// hashed in replay.test.mjs.)
import assert from 'node:assert/strict';
import { GameHarness } from '@rosie-engine/core';
import { SOUND_BYTES, SoundMixer } from '@rosie-engine/quad/audio';
import { TUNES } from '../src/content/tunes.mjs';
import { SaffronRun, Screen } from '../src/game.mjs';
import { PAD } from '../src/sim/pad.mjs';
import { RUN } from '../src/content/tuning.mjs';

for (const [name, tune] of Object.entries(TUNES))
  for (const part of tune.parts)
    part.bars.forEach((bar, i) =>
      assert.equal(bar.split(' ').length, 16, `${name}, ${part.play}, bar ${i + 1}`),
    );

const h = new GameHarness(SaffronRun, new Screen(), 1);
const { sound } = h.output;
const hold = (/** @type {string[]} */ ...names) => ({
  held: names.reduce((m, n) => m | PAD.bit(/** @type {any} */ (n)), 0),
});
const heard = new Set();
h.output.onSound = (s) => s.state.notes.forEach((n) => heard.add(n.patch));
const go = (/** @type {number} */ frames, input = hold()) => {
  for (let i = 0; i < frames; i++) h.advance(input);
};

go(5);
assert.equal(sound.music.song, 'dawn');
assert.ok(sound.bytesUsed < SOUND_BYTES);
h.advance({ ...hold('Start'), edges: [{ button: PAD.bit('Start'), down: true }] });
assert.equal(sound.music.song, null, 'quiet for the countdown');
go(RUN.ready);
assert.equal(h.state.phase, 'run');
assert.equal(sound.music.song, 'trail');
assert.ok(heard.has('count') && !heard.has('glide'));
go(120, hold('Go'));
assert.ok(heard.has('glide') && heard.has('oud') && heard.has('dum'));

// The wind sounds while it is used, and is let go after.
h.state.skiff.wind = 60;
go(30, hold('Go', 'Wind'));
const wind = () => sound.state.notes.filter((n) => n.patch === 'wind' && n.off === null).length;
assert.equal(wind(), 1);
go(60, hold('Go'));
assert.equal(wind(), 0);

// Back to a frame: the same sound from there.
const save = h.snapshot();
const listen = () => {
  const mixer = new SoundMixer(sound),
    out = [];
  for (let i = 0; i < 60; i++) {
    h.advance(hold('Go'));
    out.push(mixer.mix().slice());
  }
  return out;
};
const first = listen();
h.rewindTo(save);
assert.deepEqual(listen(), first);

// Out of time: the evening tune, once.
h.state.time = 1;
go(2);
assert.equal(sound.music.song, 'dusk');
go(600);
assert.equal(sound.music.song, null);
console.log(
  `PASS saffron-run sound: ${Object.keys(TUNES).length} tunes, ${heard.size} instruments`,
);
