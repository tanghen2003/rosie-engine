// The quad console's sound unit: waves and their loops, envelopes, FM against a formula,
// slots and priorities, songs, snapshots, and the stream for a browser. Synthetic waves and
// songs only.
import assert from 'node:assert/strict';
import { GameHarness, fnv32 } from '@rosie-engine/core';
import { QuadConsole } from '@rosie-engine/quad';
import {
  LFO_CENTS,
  LFO_RATES,
  QuadSound,
  SILENT,
  SOUND_BYTES,
  SOUND_SLOTS,
  SoundMixer,
  SoundPcmSource,
  STEP_BITS,
  attenuation,
  silentFrom,
  sineWave,
  slotStep,
  tremolo,
  vibrato,
  waveAt,
} from '@rosie-engine/quad/audio';

let checks = 0;
const ok = (v, m) => (assert.ok(v, m), checks++);
const same = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const bad = (f, re) => (assert.throws(f, re), checks++);

const FLAT = { release: 0 };
const ramp = Int16Array.from({ length: 2000 }, (_, i) => i * 10);

/** A unit with a few waves and patches. */
function unit() {
  const s = new QuadSound();
  s.load('sine', sineWave());
  s.load('ramp', { data: ramp });
  s.load('byte', { data: Int8Array.from([0, 64, 0, -64]), loop: 'normal' });
  s.define('plain', [{ wave: 'ramp', envelope: FLAT }]);
  s.define('tone', [{ wave: 'sine', envelope: FLAT }]);
  s.define('byte', [{ wave: 'byte', envelope: FLAT }]);
  s.define('four', Array(4).fill({ wave: 'sine', envelope: FLAT }));
  return s;
}
const left = (pcm) => Array.from(pcm.filter((_, i) => i % 2 === 0));
/** Mixes `frames` frames; `at(f)` runs before each. */
function listen(s, frames, at = () => {}, mixer = new SoundMixer(s)) {
  const out = [];
  for (let f = 0; f < frames; f++) {
    at(f);
    out.push(mixer.mix().slice());
    s.tick();
  }
  return out;
}

// --- pitch: the hardware's octave and 10-bit fraction (its manual's table) ---
{
  same(slotStep(0), 1 << STEP_BITS);
  same(slotStep(1536), 2 << STEP_BITS);
  same(slotStep(-1536), 1 << (STEP_BITS - 1));
  const fraction = (semi) => slotStep(semi * 128) / (1 << (STEP_BITS - 10)) - 1024;
  same(
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(fraction),
    [61, 125, 194, 266, 343, 424, 510, 601, 698, 801, 909],
  );
  ok(slotStep(99999) < 256 * (1 << STEP_BITS));
  same(slotStep(-99999), 1 << (STEP_BITS - 8));
  // The sine is in tune: an A at 440 Hz, within a cent.
  const w = sineWave();
  const hz = ((slotStep((69 - w.root) * 128) / (1 << STEP_BITS)) * 44100) / 1024;
  ok(Math.abs(1200 * Math.log2(hz / 440)) < 1, `${hz} Hz`);
}

// --- loops ---
{
  const read = (loop, from, n) =>
    Array.from({ length: n }, (_, i) =>
      waveAt({ data: ramp, root: 60, start: 2, end: 5, loop }, from + i),
    );
  same(read('normal', 0, 9), [0, 1, 2, 3, 4, 2, 3, 4, 2]);
  same(read('reverse', 0, 9), [0, 1, 4, 3, 2, 4, 3, 2, 4]);
  same(read('alternate', 0, 10), [0, 1, 2, 3, 4, 4, 3, 2, 2, 3]);
  same(read(undefined, 3, 4), [3, 4, -1, -1]);
  same(read(undefined, -2, 3), [-1, -1, 0]);
  for (const loop of ['normal', 'reverse', 'alternate'])
    for (const i of read(loop, -20, 20)) ok(i >= 2 && i < 5, `${loop} before the start`);
}

// --- envelopes ---
{
  const e = { attack: 1000, decay: 2000, level: 4, fade: 0, release: 4096 };
  same(attenuation(e, 0, null), SILENT);
  same(attenuation(e, 1000, null), 0);
  same(attenuation(e, 2000, null), 64);
  same(attenuation(e, 3000, null), 128);
  same(attenuation(e, 1e6, null), 128);
  same(attenuation(e, 5000 + 400, 5000), 228);
  same(silentFrom(e, null), Infinity);
  for (const [env, off] of [
    [e, 5000],
    [e, 400],
    [{ ...e, fade: 30000 }, null],
    [{ ...e, fade: 30000, release: 90000 }, 2500],
    [{ ...e, release: 0 }, 1200],
  ]) {
    const end = silentFrom(env, off);
    ok(attenuation(env, end, off) >= SILENT, 'silent at the end');
    ok(attenuation(env, end - 1, off) < SILENT, 'heard just before');
  }
  let last = SILENT;
  for (let t = 0; t <= 1000; t++) {
    const a = attenuation(e, t, null);
    ok(a <= last, 'the attack only rises');
    last = a;
  }
}

// --- LFO: the closed form against a running sum of the triangle ---
{
  const l = { rate: 23, pitch: 7, level: 6 },
    half = Math.round(2205000 / LFO_RATES[23]);
  let sum = 0,
    worst = 0;
  for (let t = 0; t < half * 4; t++) {
    worst = Math.max(worst, Math.abs(sum - vibrato(l, t)));
    const x = (t + 0.5) % (half * 2),
      tri = x < half ? 1 - (2 * x) / half : (2 * (x - half)) / half - 1;
    sum += tri * (2 ** (LFO_CENTS[7] / 1200) - 1);
  }
  ok(worst < 0.05, `vibrato off by ${worst} samples`);
  same([tremolo(l, 0), tremolo(l, half), tremolo(l, half * 2)], [0, 128, 0]);
  same([vibrato(null, 5), tremolo({ rate: 1, pitch: 0, level: 0 }, 5)], [0, 0]);
}

// --- samples: as they are, half speed between two, 8 bits, volume and pan ---
{
  const s = unit(),
    m = new SoundMixer(s);
  const id = s.play('plain');
  same(left(m.mix()).slice(0, 5), [0, 10, 20, 30, 40]);
  s.setVolume(id, 64);
  same(left(m.mix()).slice(0, 5), [0, 5, 10, 15, 20], 'the same frame again, changed');
  s.setVolume(id, 128, 15);
  const right = m.mix();
  ok(
    left(right).every((v) => v === 0),
    'all to the right',
  );
  same(right[21], 100);
  s.setVolume(id, 128, 2);
  same(m.mix()[200], Math.trunc(1000 / 2), '6 dB less on the left for 2 steps');
  s.stop(id);
  s.play('plain', { key: 48 });
  same(left(m.mix()).slice(0, 5), [0, 5, 10, 15, 20]);
  const b = unit();
  b.play('byte');
  same(left(new SoundMixer(b).mix()).slice(0, 5), [0, 16384, 0, -16384, 0]);
  // A wave without a loop ends and frees its slot: 2000 samples are under 3 frames.
  const o = unit();
  o.play('plain');
  o.tick();
  o.tick();
  same(o.slotsUsed, 1);
  o.tick();
  same(o.slotsUsed, 0);
}

// --- FM: one sine moves another, against the formula ---
{
  const s = unit();
  s.define('fm', [
    { wave: 'sine', ratio: 2, level: 16, envelope: FLAT, out: 0 },
    { wave: 'sine', by: 0, depth: 10, envelope: FLAT },
  ]);
  s.play('fm', { key: 69 });
  const got = left(listen(s, 1)[0]);
  const step = s.step(s.patches.get('fm')[1], 69 * 128) / (1 << STEP_BITS) / 1024;
  let worst = 0;
  got.forEach((v, t) => {
    const m = Math.sin(2 * Math.PI * 2 * step * t) / 2; // level 16: 6 dB down
    const want = 32767 * Math.sin(2 * Math.PI * (step * t + m * (1024 / 1024)));
    worst = Math.max(worst, Math.abs(v - want));
  });
  ok(worst < 600, `FM off by ${worst} of 32768`);
  // Depth 4 and less do nothing.
  const plain = unit();
  plain.define('none', [
    { wave: 'sine', out: 0, envelope: FLAT },
    { wave: 'sine', by: 0, depth: 4, envelope: FLAT },
  ]);
  plain.play('none');
  const bare = unit();
  bare.play('tone');
  same(listen(plain, 2), listen(bare, 2));
}

// --- feedback and a later slot carry samples from frame to frame ---
{
  const build = () => {
    const s = unit();
    s.define('back', [
      { wave: 'sine', by: [0, 1], depth: 9, envelope: FLAT },
      { wave: 'sine', ratio: 3, out: 0, envelope: FLAT },
    ]);
    s.play('back', { key: 50 });
    return s;
  };
  const a = listen(build(), 6);
  same(a, listen(build(), 6));
  const s = build(),
    m = new SoundMixer(s);
  listen(s, 3, () => {}, m);
  const once = m.mix().slice();
  s.setVolume(0, 127);
  m.mix();
  s.setVolume(0, 128);
  same(m.mix().slice(), once, 'mixing a frame again starts from where it began');
  same(once, a[3]);
}

// --- a change of key goes on where the wave is, with vibrato too ---
{
  const s = unit();
  s.define('voice', [{ wave: 'sine', envelope: FLAT, lfo: { rate: 24, pitch: 6 } }]);
  const id = s.play('voice', { key: 60 });
  const out = listen(s, 8, (f) => f > 1 && s.setKey(id, 60 + f * 2)).flatMap(left);
  let jump = 0;
  for (let i = 1; i < out.length; i++) jump = Math.max(jump, Math.abs(out[i] - out[i - 1]));
  ok(jump < 4500, `a jump of ${jump}`);
  same(s.state.notes[0].key, 74 * 128);
}

// --- slots: what gives way, and what does not ---
{
  const s = unit();
  const ids = Array.from({ length: 8 }, (_, i) => s.play('four', { priority: i === 0 ? 5 : 1 }));
  same(s.slotsUsed, SOUND_SLOTS);
  same(s.play('tone', { priority: 0 }), -1, 'nothing gives way to a lower priority');
  same(s.slotsUsed, SOUND_SLOTS);
  const n = s.play('tone', { priority: 1 });
  ok(n > 0 && !s.isPlaying(ids[1]), 'the oldest of the lowest goes');
  ok(s.isPlaying(ids[0]) && s.isPlaying(ids[2]));
  same(s.slotsUsed, 29);
  s.release(n);
  s.tick();
  ok(!s.isPlaying(n));
  s.release(12345); // a note that is gone: nothing happens
  same(s.slotsUsed, 28);
}

// --- noise and the reverb ---
{
  const s = unit();
  s.define('hiss', [{ wave: 'noise', envelope: { fade: 8000 }, effect: 6 }]);
  s.setReverb({ bytes: 16384, feedback: 80, mix: 90 });
  same(s.bytesUsed, 2048 + 4000 + 4 + 16384);
  s.play('hiss');
  const pcm = listen(s, 40);
  const power = (f) => pcm[f].reduce((a, v) => a + v * v, 0) / pcm[f].length;
  ok(power(0) > 1e7, 'noise');
  ok(Math.abs(pcm[0].reduce((a, v) => a + v, 0) / 1470) < 1500, 'around zero');
  same(s.slotsUsed, 0);
  ok(power(20) > 0 && power(39) < power(20), 'the reverb rings on and fades');
  s.setReverb(null);
  same(s.bytesUsed, 6052);
}

// --- songs ---
const SONG = {
  resolution: 4,
  tempo: 500000,
  events: [
    { at: 0, ch: 0, type: 'program', program: 1 },
    { at: 0, ch: 0, type: 'on', key: 60, velocity: 127 },
    { at: 2, ch: 0, type: 'bend', value: 4096 },
    { at: 4, ch: 0, type: 'off', key: 60 },
    { at: 4, ch: 9, type: 'on', key: 36, velocity: 100 },
    { at: 4, ch: 0, type: 'control', control: 10, value: 127 },
    { at: 6, ch: 0, type: 'on', key: 64, velocity: 127 },
    { at: 7, ch: 0, type: 'control', control: 7, value: 50 },
    { at: 7, ch: 0, type: 'control', control: 123, value: 0 },
  ],
  length: 8,
  loop: { start: 4, end: 8 },
};
const BANK = {
  0: [
    { patch: 'byte', keyHigh: 40, key: 72 },
    { patch: 'four', keyLow: 41 },
  ],
  1: [{ patch: 'tone', volume: 100 }],
};
function player(loop = true) {
  const s = unit();
  s.music.load('song', SONG, BANK);
  s.music.play('song', { loop, priority: -1 });
  return s;
}
{
  const s = player();
  const keys = [];
  // A tick is 7.5 frames.
  for (let f = 0; f < 140; f++) {
    const down = s.state.notes.filter((n) => n.off === null);
    keys.push(down.map((n) => `${n.patch}:${n.key / 128}:${n.channel}:${n.pan}`).join());
    s.tick();
  }
  same(keys[0], 'tone:60:0:0');
  same(keys[15], 'tone:61:0:0', 'half a full bend is a semitone');
  same(keys[30], 'byte:72:9:0', 'a drum at its own key');
  same(keys[45], 'byte:72:9:0,tone:65:0:15');
  same(keys[53], 'byte:72:9:0', 'control 123 lets the notes of a channel go');
  same(keys[60], keys[30], 'round again from the loop start');
  same(keys[90], keys[60]);
  s.music.stop();
  same(s.music.song, null);
  const once = player(false);
  for (let f = 0; f < 62; f++) once.tick();
  same([once.music.song, once.slotsUsed], [null, 0]);
  // An effect takes the song's slots; the song goes on.
  const taken = player();
  for (let i = 0; i < 8; i++) taken.play('four');
  ok(!taken.state.notes.some((n) => n.channel !== null));
  for (let f = 0; f < 40; f++) taken.tick();
  same(taken.music.song, 'song');
  // Muting a channel leaves the others.
  const m = player();
  ok(new SoundMixer(m).mix(m.state, 1).every((v) => v === 0));
  ok(new SoundMixer(m).mix(m.state, 2).some((v) => v !== 0));
}

// --- snapshots: alone, through JSON, and in a console's session ---
{
  const a = player();
  listen(a, 37);
  const save = JSON.parse(JSON.stringify(a.snapshot()));
  const want = listen(a, 60);
  const b = unit();
  b.music.load('song', SONG, BANK);
  b.play('four');
  b.restore(save);
  same(listen(b, 60), want, 'the same sound from a snapshot');
  b.restore(null);
  same([b.slotsUsed, b.music.song, b.state.frame], [0, null, 0]);

  class Screen extends QuadConsole {
    constructor() {
      const sound = unit();
      super({ width: 16, height: 16, sound });
      this.sound = sound;
    }
  }
  const Game = {
    init: () => ({ n: 0 }),
    step: (s, held) => ((s.n += held), []),
    present(s, _e, screen) {
      if (s.n % 5 === 1) screen.sound.play('tone', { key: 40 + (s.n % 30) });
      screen.sound.tick();
    },
    snapshot: (s) => ({ ...s }),
    restore: (d) => ({ ...d }),
  };
  const h = new GameHarness(Game, new Screen(), 1);
  for (let f = 0; f < 20; f++) h.advance(1);
  const at = h.snapshot();
  const run = () => {
    const m = new SoundMixer(h.output.sound);
    return Array.from({ length: 12 }, () => (h.advance(1), m.mix().slice()));
  };
  const first = run();
  h.rewindTo(at);
  same(run(), first, 'rewinding brings the sound back');
  const { sound: _, ...old } = h.output.snapshot();
  h.output.restore(old);
  same(h.output.sound.slotsUsed, 0, 'a snapshot without sound leaves it silent');
}

// --- the stream: every note on its frame, whatever the chunks ---
const stream = (source, count) => {
  const [l, r] = [new Int16Array(count), new Int16Array(count)];
  source.render(l, r, count);
  return l;
};
{
  const play = (s, f) => f % 7 === 3 && s.play('plain', { key: 60 + (f % 5) });
  const a = unit(),
    want = listen(a, 40, (f) => play(a, f)).flatMap(left);
  const s = unit(),
    source = new SoundPcmSource(s, 4),
    got = [];
  for (let f = 0; f < 40; f++) {
    play(s, f);
    source.hear();
    s.tick();
    if (f >= 4 && f % 2 === 0) got.push(...stream(source, 735 * 2));
  }
  same(got, want.slice(0, got.length), 'mixed exactly as the game played it');
}
{
  // The game stops: a held note goes on without a break; then it goes on with the game.
  const s = unit(),
    source = new SoundPcmSource(s, 2);
  s.play('tone', { key: 57 });
  const whole = unit();
  whole.play('tone', { key: 57 });
  const want = listen(whole, 12).flatMap(left);
  const frame = () => (source.hear(), s.tick());
  frame();
  frame();
  const got = [...stream(source, 735 * 5)];
  for (let i = 0; i < 4; i++) frame();
  got.push(...stream(source, 735 * 7));
  same(got, want);
  // A jump back drops what waits and plays the frame's own notes.
  const save = s.snapshot();
  for (let i = 0; i < 3; i++) frame();
  s.restore(save);
  s.stop(0);
  frame();
  frame();
  ok(stream(source, 735).every((v) => v === 0));
  // Muted by channel: songs' notes only.
  const m = player(),
    quiet = new SoundPcmSource(m, 1);
  quiet.setMutedChannels(1);
  quiet.hear();
  ok(stream(quiet, 735).every((v) => v === 0));
  // Far behind: the oldest frames go, and it does not grow.
  const far = unit(),
    late = new SoundPcmSource(far, 2);
  for (let i = 0; i < 100; i++) (late.hear(), far.tick());
  far.play('tone', { key: 60 });
  late.hear();
  ok(
    [...stream(late, 735 * 7)].some((v) => v !== 0),
    'near the newest frame',
  );
}

// --- misuse ---
bad(() => unit().load('sine', sineWave()), /already/);
bad(() => unit().load('noise', sineWave()), /already/);
bad(() => unit().load('x', { data: [1, 2] }), /samples/);
bad(() => unit().load('x', { data: ramp, loop: 'normal', start: 9, end: 9 }), /loop/);
bad(() => unit().load('x', { data: ramp, end: 9999 }), /loop/);
bad(() => unit().load('x', { data: ramp, loop: 'round' }), /loop/);
bad(() => unit().load('x', { data: ramp, root: 0.001 }), /root/);
bad(() => unit().load('x', { data: new Int16Array(70000) }), /65536/);
bad(() => unit().define('x', []), /slots/);
bad(() => unit().define('tone', [{ wave: 'sine' }]), /already/);
bad(() => unit().define('x', [{ wave: 'none' }]), /no wave/);
bad(() => unit().define('x', [{ wave: 'sine', out: 0 }]), /never heard/);
bad(() => unit().define('x', [{ wave: 'sine', by: 1 }]), /by/);
bad(() => unit().define('x', [{ wave: 'sine', ratio: 0.3 }]), /ratio/);
bad(() => unit().define('x', [{ wave: 'sine', envelope: { level: 40 } }]), /level/);
bad(() => unit().define('x', [{ wave: 'sine', lfo: { rate: 99 } }]), /rate/);
bad(() => unit().play('none'), /no patch/);
bad(() => unit().play('tone', { volume: 200 }), /volume/);
bad(() => unit().play('tone', { key: 60.001 }), /key/);
bad(() => unit().setReverb({ bytes: SOUND_BYTES, feedback: 1, mix: 1 }), /full/);
bad(() => unit().setReverb({ bytes: 4096, feedback: 500, mix: 1 }), /feedback/);
bad(() => unit().music.play('none'), /no song/);
bad(() => unit().music.load('x', SONG, { 0: [{ patch: 'none' }] }), /no patch/);
bad(() => unit().music.load('x', SONG, { 0: [{ patch: 'tone', pan: 16 }] }), /pan/);
bad(() => player().music.load('song', SONG, BANK), /already/);
bad(() => player().music.play('song', { priority: 0.5 }), /priority/);
bad(() => unit().restore(player().snapshot()), /no song/);
bad(() => new QuadSound({ fps: 30 }), /fps/);
bad(() => new SoundPcmSource(unit(), 0), /delay/);
{
  const s = unit();
  s.define('own', [{ wave: 'sine' }]);
  s.play('own');
  bad(() => unit().restore(s.snapshot()), /no patch/);
  const full = new QuadSound();
  for (let i = 0; i < 4; i++) full.load(`w${i}`, { data: new Int16Array(65536) });
  same(full.bytesUsed, SOUND_BYTES);
  bad(() => full.load('more', { data: new Int8Array(1) }), /full/);
}

// --- everything at once: one hash of the sound, the same on every engine ---
{
  const s = player();
  s.define('bell', [
    { wave: 'sine', ratio: 3.5, level: 20, out: 0, envelope: { fade: 30000 }, by: 0, depth: 8 },
    { wave: 'sine', by: 0, depth: 10, out: 5, effect: 5, envelope: { attack: 90, fade: 80000 } },
    {
      wave: 'noise',
      level: 30,
      out: 4,
      pan: -6,
      envelope: { fade: 4000 },
      lfo: { rate: 20, level: 5 },
    },
  ]);
  s.setReverb({ bytes: 32768, feedback: 96, mix: 70 });
  const pcm = listen(s, 180, (f) => f % 25 === 0 && s.play('bell', { key: 60 + (f % 24) }));
  const h = fnv32(new Uint8Array(Int16Array.from(pcm.flatMap((p) => [...p])).buffer));
  same(h, 'ebe92924');
}
console.log(`PASS quad-audio: ${checks} checks`);
