// poly (experimental) audio: the block ADPCM format, volume envelopes, the VirtualSpu
// command model (voices, priorities, sound memory, snapshots, the AudioSync shape) and the
// integer mixer with its reverb, adsrFromRegisters (the era's envelope registers), and SpuPcmSource (core's PcmSource). Synthetic sounds only; a hash chain of mixed frames pins
// the whole path.
import assert from 'node:assert/strict';
import { AudioSync, fixedSin, fnv32 } from '@rosie-engine/core';
import {
  decodeBlock,
  decodeAdpcm,
  encodeAdpcm,
  envelopeAt,
  checkAdsr,
  ADSR_HOLD,
  adsrFromRegisters,
  ADSR_MAX_SAMPLES,
  VirtualSpu,
  SpuMixer,
  SpuPcmSource,
  SpuReverb,
  SPU_VOICES,
  SOUND_RAM,
  ADPCM_END,
  ADPCM_REPEAT,
  ADPCM_LOOP_START,
} from '@rosie-engine/poly/audio';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (fn, re) => (assert.throws(fn, re), checks++);

// One block by hand: header, flags, then 14 bytes of nibbles (low first).
const block = (header, nibbles) => {
  const b = new Uint8Array(16);
  b[0] = header;
  nibbles.forEach((n, i) => (b[2 + (i >> 1)] |= (n & 15) << ((i & 1) * 4)));
  return b;
};

// --- decoding, worked by hand ---
{
  // Filter 1 (60/64 of the last sample), shift 12 (values as they are): 7, then -1 + 7.
  const out = new Int16Array(28),
    st = { s1: 0, s2: 0 };
  decodeBlock(block(0x1c, [7, -1]), 0, st, out);
  eq([...out.slice(0, 4)], [7, 6, 6, 6]); // (6 * 60 + 32) >> 6 = 6 holds
  eq(st, { s1: 6, s2: 6 });
  // Filter 2 (115/64, -52/64), shift 0 (values times 4096): 4096, 7360, 9897.
  const two = new Int16Array(28);
  decodeBlock(block(0x20, [1]), 0, { s1: 0, s2: 0 }, two);
  eq([...two.slice(0, 3)], [4096, 7360, 9897]);
  // Clamped to 16 bits: 7 * 4096, then 122/64 of it.
  const loud = new Int16Array(28);
  decodeBlock(block(0x40, [7]), 0, { s1: 0, s2: 0 }, loud);
  eq([...loud.slice(0, 2)], [28672, 32767]);
  // The state carries into the next block.
  const both = decodeAdpcm(new Uint8Array([...block(0x1c, [7]), ...block(0x1c, [0])]));
  eq(both.length, 56);
  eq(both[28], (both[27] * 60 + 32) >> 6);
}

// --- encoding ---
{
  const sine = Int16Array.from({ length: 1000 }, (_, i) => fixedSin(i * 96) >> 3);
  const a = encodeAdpcm(sine, { rate: 22050 });
  eq(a.rate, 22050);
  eq(a.data.length, Math.ceil(1000 / 28) * 16);
  eq(encodeAdpcm(sine, { rate: 22050 }).data, a.data); // deterministic
  const back = decodeAdpcm(a.data);
  let signal = 0,
    noise = 0;
  for (let i = 0; i < 1000; i++) {
    signal += sine[i] * sine[i];
    noise += (back[i] - sine[i]) ** 2;
  }
  ok(signal / noise > 1000, `signal to noise ${signal / noise}`); // better than 30 dB
  ok(back.slice(1000).every((s) => Math.abs(s) < 256)); // the padding fades toward silence
  // Flags: the last block ends; a loop marks its start and repeats.
  const last = a.data.length - 16;
  eq(a.data[last + 1], ADPCM_END);
  const looped = encodeAdpcm(sine, { loopStart: 60 });
  eq(looped.data[2 * 16 + 1], ADPCM_LOOP_START);
  eq(looped.data[last + 1], ADPCM_END | ADPCM_REPEAT);
  eq(encodeAdpcm([]).data.length, 16);
  throws(() => encodeAdpcm(sine, { loopStart: 1008 }), /loop start 1008/); // 36 blocks
  throws(() => encodeAdpcm(sine, { rate: 0 }), /sample rate 0/);
}

// --- envelopes ---
{
  const lin = { attack: 100, decay: 100, sustain: 16000, release: 200 };
  eq(
    [0, 50, 100, 150, 200, 1000].map((t) => envelopeAt(lin, t, null)),
    [0, 16383, 32767, 24383, 16000, 16000],
  );
  eq(
    [1000, 1100, 1199, 1200, 5000].map((t) => envelopeAt(lin, t, 1000)),
    [16000, 8000, 80, 0, 0],
  );
  // Released during the attack: down from where it got to.
  eq(envelopeAt(lin, 150, 50), 16383 >> 1);
  // The square curve falls faster at first.
  const exp = { ...lin, curve: 'exp' };
  eq(envelopeAt(exp, 1100, 1000), 4000);
  eq(envelopeAt(exp, 150, null), 16000 + Math.trunc((16767 * 50 * 50) / 10000));
  eq(envelopeAt(ADSR_HOLD, 0, null), 32767);
  eq(envelopeAt(ADSR_HOLD, 10, 5), 0); // no release: silent at once
  throws(() => checkAdsr({ ...lin, attack: -1 }), /adsr attack -1/);
  throws(() => checkAdsr({ ...lin, release: 441001 }), /adsr release 441001/);
  throws(() => checkAdsr({ ...lin, sustain: 40000 }), /adsr sustain 40000/);
  throws(() => checkAdsr({ ...lin, curve: 'log' }), /adsr curve log/);
}

// A sound of n blocks at 44.1 kHz whose samples are all `level` (filter 1 holds a value).
function flat(n, level = 4096, loop = false) {
  const pcm = new Int16Array(n * 28).fill(level);
  return encodeAdpcm(pcm, { rate: 44100, ...(loop ? { loopStart: 0 } : {}) });
}

// --- the command model ---
{
  const spu = new VirtualSpu();
  eq([spu.fps, spu.samplesPerFrame, spu.soundRam], [60, 735, SOUND_RAM]);
  eq(new VirtualSpu({ fps: 50 }).samplesPerFrame, 882);
  throws(() => new VirtualSpu({ fps: 30 }), /fps 30/);
  spu.load('blip', flat(3)); // 84 samples: ends within the first frame
  spu.load('hum', flat(2, 4096, true));
  eq(spu.ramUsed, 5 * 16);
  throws(() => spu.load('blip', flat(1)), /already loaded/);
  // A block header with a shift past 12 or a filter past the fifth is refused.
  for (const head of [13, 15, 5 << 4]) {
    const bad = flat(2);
    bad.data[16] = head;
    throws(() => spu.load('bad', bad), /block 1 has a bad header/);
  }
  throws(() => spu.load('odd', { data: new Uint8Array(10), rate: 1 }), /not whole blocks/);
  throws(() => spu.play('nope'), /no sound nope/);
  // Sound memory: the hardware's size, or more if a game relaxes it.
  const small = new VirtualSpu({ soundRam: 64 });
  small.load('a', flat(3));
  throws(() => small.load('b', flat(2)), /sound memory full: sound b needs 32 bytes, 16 free/);
  throws(() => small.setReverb({ bytes: 64, feedback: 64, mix: 64 }), /the reverb needs 64/);

  // Voices: free ones first, then the lowest priority (oldest first), else refused.
  eq(spu.play('blip'), 0);
  spu.tick();
  eq(spu.voices[0], null); // its 84 samples ended in frame 0
  for (let i = 0; i < SPU_VOICES; i++) eq(spu.play('hum', { priority: i < 2 ? 1 : 5 }), i);
  eq(spu.play('hum', { priority: 0 }), -1);
  eq(spu.play('hum', { priority: 1 }), 0); // the oldest of the two at priority 1
  eq(spu.play('hum', { priority: 1 }), 1);
  eq(spu.play('hum', { priority: 1 }), 0);
  eq(spu.play('hum', { voice: 7 }), 7);
  throws(() => spu.play('hum', { voice: 24 }), /voice 24/);
  throws(() => spu.play('hum', { pitch: 0 }), /pitch 0/);
  throws(() => spu.play('hum', { volume: 129 }), /volume 129,129: one or two integers 0\.\.128/);
  // A looping voice lasts until released, then for its release.
  spu.stop(7);
  eq(spu.voices[7], null);
  spu.play('hum', { voice: 7, adsr: { attack: 0, decay: 0, sustain: 32767, release: 1470 } });
  for (let i = 0; i < 10; i++) spu.tick();
  ok(spu.voices[7]);
  spu.keyOff(7);
  const offAt = spu.frame;
  spu.keyOff(7); // a second release changes nothing
  eq(spu.voices[7].off, offAt);
  spu.tick();
  ok(spu.voices[7]);
  spu.tick();
  eq(spu.voices[7], null); // 1470 samples: two frames

  // Music, and the AudioSync shape.
  spu.playMusic('night', 30);
  spu.tick();
  eq(spu.music, { track: 'night', position: 31, playing: true });
  const st = spu.audioState();
  eq(st.frame, spu.frame);
  eq(st.sfx, { id: 'hum', end: spu.frame + 3600 * 60 }); // a loop reports an hour ahead
  const calls = [];
  const sink = new Proxy(
    {},
    {
      get:
        (_, k) =>
        (...a) =>
          calls.push([k, ...a]),
    },
  );
  new AudioSync(sink, 60).apply(st);
  eq(calls[0], ['startMusic', 'night', 31 / 60]);
  eq(calls[1][0], 'playSfx');
  spu.stopMusic();
  eq(spu.music, null);
  throws(() => spu.playMusic('x', -1), /music position/);

  // Snapshots: plain data, round trip, version and sounds checked.
  const snap = spu.snapshot();
  eq(JSON.parse(JSON.stringify(snap)), snap);
  const copy = new VirtualSpu();
  copy.load('blip', flat(3));
  copy.load('hum', flat(2, 4096, true));
  copy.restore(snap);
  eq(copy.snapshot(), snap);
  throws(() => copy.restore({ ...snap, version: 2 }), /newer than this engine/);
  throws(() => copy.restore({ ...snap, voices: [] }), /voices/);
  throws(() => new VirtualSpu().restore(snap), /no sound hum/);
}

// --- reverb settings ---
{
  const spu = new VirtualSpu();
  spu.setReverb({ bytes: 8192, feedback: 100, mix: 64 });
  eq(spu.ramUsed, 8192);
  spu.setReverb({ bytes: 4096, feedback: 100, mix: 64 });
  eq(spu.ramUsed, 4096);
  spu.setReverb(null);
  eq(spu.ramUsed, 0);
  throws(() => spu.setReverb({ bytes: 63, feedback: 0, mix: 0 }), /work area 63/);
  throws(() => spu.setReverb({ bytes: 64, feedback: 128, mix: 0 }), /feedback 128/);
  throws(() => spu.setReverb({ bytes: 64, feedback: 0, mix: 129 }), /mix 129/);
}

// --- mixing ---
{
  const spu = new VirtualSpu();
  spu.load('hum', flat(4, 4096, true));
  const mixer = new SpuMixer(spu);
  const out = mixer.mix();
  eq(out.length, 1470);
  ok(out.every((s) => s === 0)); // silence
  // One voice: sample 4096 at full envelope, volume 64 left and 128 right.
  spu.play('hum', { volume: [64, 128] });
  spu.tick();
  const pcm = decodeAdpcm(flat(4, 4096, true).data);
  const f = mixer.mix();
  const at = 735 % (4 * 28); // the first sample of frame 1, in the loop
  const s = (pcm[at] * 32767) >> 15;
  eq([f[0], f[1]], [(s * 64) >> 7, (s * 128) >> 7]);
  const first = Array.from(f);
  eq(Array.from(mixer.mix()), first); // the same frame again: the same samples
  // Changed in the same frame: mixed again, from the reverb as it was before the frame.
  spu.setReverb({ bytes: 4096, feedback: 90, mix: 64 });
  spu.play('hum', { volume: [100, 100], reverb: true });
  const changed = Array.from(mixer.mix());
  ok(
    changed.some((v, i) => v !== first[i]),
    'a voice keyed on in the frame is heard',
  );
  spu.play('hum', { volume: [20, 20], reverb: true });
  const again = Array.from(mixer.mix()),
    fresh = new SpuMixer(spu);
  eq(again, Array.from(fresh.mix()), 'mixing a frame again = mixing it once');
  spu.tick();
  eq(Array.from(mixer.mix()), Array.from(fresh.mix()), 'and the reverb goes on alike');
  throws(() => new SpuMixer(spu, { interpolation: 'cubic' }), /interpolation cubic/);
}

// The reverb's lines saturate: full feedback on a loud, long input never overflows 32 bits.
{
  const rv = new SpuReverb({ bytes: 512, feedback: 127, mix: 128 });
  let worst = 0;
  for (let i = 0; i < 200000; i++) worst = Math.max(worst, Math.abs(rv.step(32767 * 24)));
  ok(worst < 1 << 24, `reverb output ${worst}`);
  ok(worst > 1 << 20, 'it still rings');
}

// A short sequence: a looping hum with reverb, blips at changing pitches, releases.
function run(frames, interpolation, from = null, reverb = true) {
  const spu = new VirtualSpu();
  const tone = Int16Array.from({ length: 28 * 40 }, (_, i) => fixedSin(i * 200) >> 2);
  spu.load('tone', encodeAdpcm(tone, { rate: 22050 }));
  spu.load('hum', encodeAdpcm(tone, { rate: 11025, loopStart: 280 }));
  if (reverb) spu.setReverb({ bytes: 16384, feedback: 90, mix: 48 });
  const mixer = new SpuMixer(spu, { interpolation });
  if (from) spu.restore(from.snap);
  const hashes = [];
  let snap = null;
  for (let f = spu.frame; f < frames; f++) {
    if (f === 2)
      spu.play('hum', {
        volume: 80,
        reverb: true,
        adsr: { attack: 2000, decay: 4000, sustain: 20000, release: 6000, curve: 'exp' },
      });
    if (f % 7 === 0)
      spu.play('tone', { pitch: 3000 + (f % 5) * 777, volume: [100, 40], reverb: f % 2 === 0 });
    if (f === 90) spu.keyOff(0);
    if (f === 60) snap = spu.snapshot();
    spu.tick();
    hashes.push(fnv32(new Uint8Array(mixer.mix().buffer)));
  }
  return { hashes, snap };
}
{
  const a = run(150, 'nearest'),
    b = run(150, 'nearest');
  eq(a.hashes, b.hashes);
  ok(new Set(a.hashes).size > 100);
  ok(run(150, 'linear').hashes.join() !== a.hashes.join());
  // Restored at frame 60, the samples go on the same; with reverb, only its tail differs
  // (it starts empty), so the frames differ at first.
  const dry = run(150, 'nearest', null, false);
  const c = run(150, 'nearest', { snap: dry.snap }, false);
  eq(c.hashes, dry.hashes.slice(60));
  const wet = run(150, 'nearest', { snap: a.snap });
  eq(wet.hashes.length, 90);
  ok(wet.hashes[0] !== a.hashes[60]);
  eq(fnv32(new TextEncoder().encode(a.hashes.join())), '2f368342');
}

// --- SpuPcmSource: the mixer pulled as core's PcmSource ---
{
  // Units with the same sounds: `live` is the game's, `twin` is mixed directly.
  const unit = (reverb = true) => {
    const spu = new VirtualSpu();
    spu.load('hum', flat(2, 4096, true));
    spu.load('blip', flat(30, 6000));
    if (reverb) spu.setReverb({ bytes: 8192, feedback: 60, mix: 40 });
    return spu;
  };
  const pull = (src, frames) => {
    const n = 735 * frames,
      l = new Int16Array(n),
      r = new Int16Array(n);
    src.render(l, r, n);
    return [l, r];
  };
  const left = (m) => Array.from({ length: m.length / 2 }, (_, i) => m[2 * i]);
  const silent = (a) => a.every((v) => v === 0);

  // In step with the game, in chunks that do not line up with frames: the same samples.
  {
    const live = unit(),
      twin = unit(),
      mixer = new SpuMixer(twin),
      src = new SpuPcmSource(live);
    eq(src.sampleRate, 44100);
    const L = new Int16Array(500),
      R = new Int16Array(500),
      got = [],
      want = [];
    for (const spu of [live, twin]) spu.play('hum', { reverb: true, volume: [100, 60] });
    let pulled = 0;
    for (let f = 0; f < 12; f++) {
      if (f === 4) for (const spu of [live, twin]) spu.play('blip', { pitch: 5000 });
      const m = mixer.mix();
      for (let i = 0; i < m.length; i += 2) want.push(m[i], m[i + 1]);
      while (pulled < (f + 1) * 735) {
        const n = Math.min(500, (f + 1) * 735 - pulled);
        src.render(L, R, n);
        for (let i = 0; i < n; i++) got.push(L[i], R[i]);
        pulled += n;
      }
      for (const spu of [live, twin]) spu.tick();
    }
    ok(got.length === want.length && got.every((v, i) => v === want[i]), 'pulled = mixed');
    ok(want.some((v) => v !== 0));
  }

  // Ahead of the game (as a sink is): a note keyed on meanwhile is heard whole, from its
  // start, at the next frame mixed; a release likewise; held voices carry on meanwhile.
  {
    const live = unit(false),
      src = new SpuPcmSource(live),
      at12 = () => JSON.stringify(live.snapshot());
    live.play('hum', { volume: 100 });
    pull(src, 6); // six frames ahead of the game
    const ahead = pull(src, 30)[0];
    ok(!silent(ahead.subarray(735 * 29)), 'the hum goes on past the game');
    eq(live.frame, 0, 'the game unit is not ticked');
    const before = at12();
    live.tick();
    const v = live.play('blip', { pitch: 4096 });
    const got = left(Array.from(pull(src, 1)[0]).flatMap((x) => [x, 0]));
    // The reference: the hum as old as on the copy, the blip new.
    const ref = unit(false);
    ref.play('hum', { volume: 100 });
    for (let f = 0; f < 36; f++) ref.tick();
    ref.play('blip', { pitch: 4096 });
    eq(got, left(new SpuMixer(ref).mix()), 'the blip from its first sample');
    // A release seen later starts from its first frame too.
    pull(src, 3);
    live.keyOff(v);
    for (let f = 0; f < 3; f++) ref.tick();
    ref.keyOff(ref.voices.findIndex((x) => x && x.sound === 'blip'));
    const rel = Array.from(pull(src, 1)[0]);
    eq(rel, left(new SpuMixer(ref).mix()), 'the release from its start');
    ok(before !== at12(), 'the game changed its unit');
    const mine = at12();
    pull(src, 5);
    eq(at12(), mine, 'playback never changes the game unit');
  }

  // Mute and unmute: a held voice comes back at the next frame, with no game change.
  {
    const live = unit(false),
      src = new SpuPcmSource(live);
    live.play('hum', { volume: 100 });
    src.startSfx('anything', 10); // nothing to do: sounds are voices
    ok(!silent(pull(src, 1)[0]));
    src.setMutedChannels(1);
    ok(silent(pull(src, 2)[0]), 'voice 0 muted');
    src.setMutedChannels(0);
    ok(!silent(pull(src, 1)[0]), 'and back at once');
  }

  // A seek places the voices again and keeps the reverb's tail.
  {
    const live = unit(),
      src = new SpuPcmSource(live);
    const v = live.play('hum', { volume: 120, reverb: true });
    pull(src, 20);
    live.stop(v);
    src.seekMusic('x', 0);
    const after = pull(src, 2)[0];
    ok(!silent(after), 'the echo goes on after the seek');
    ok(silent(pull(src, 120)[0].subarray(735 * 119)), 'and dies away');
    // After a seek, a voice that was ahead is placed again from the live state.
    live.tick();
    live.play('blip');
    src.seekMusic(null, live.frame);
    ok(!silent(pull(src, 1)[0]));
  }

  // A sink seeks on unlock and on drift, mid-play: notes keyed on between seeks are
  // still heard, and a held voice is not cut.
  {
    const live = unit(false),
      src = new SpuPcmSource(live);
    src.seekMusic('song', 0); // unlock
    live.play('hum', { volume: 100 });
    for (let f = 0; f < 40; f++) {
      if (f % 7 === 3) src.seekMusic('song', live.frame); // drift
      ok(!silent(pull(src, 1)[0]), `the hum at ${f}`);
      live.tick();
      if (f === 20) live.play('blip', { volume: 127 });
    }
    const quiet = new SpuPcmSource(live);
    live.stop(0);
    live.stop(1);
    quiet.seekMusic(null, live.frame); // stopMusic
    ok(silent(pull(quiet, 2)[0]), 'nothing playing: silence');
  }
}

// adsrFromRegisters: hand-counted hardware steps.
{
  const A = adsrFromRegisters;
  // Linear attack, shift 0, step 7: +14336 a sample, full on the third (clamped). Sustain
  // level 15 is full, so no decay; linear release, shift 0: -16384, 32767 -> 16383 -> 0.
  eq(A(0x000f, 0), { attack: 3, decay: 0, sustain: 32767, release: 2, curve: 'linear' });
  // Shift 11: +7 every sample, 4681 steps; shift 13: every fourth sample.
  eq(A(0x2c0f, 0).attack, 4681, 'linear attack, shift 11');
  eq(A(0x340f, 0).attack, 18724, 'linear attack, shift 13');
  // Exponential: +7 a sample up to past 0x6000 (3511 steps), then a step every 4 samples
  // (1170 steps): 3511 + 4680.
  eq(A(0xac0f, 0).attack, 8191, 'exponential attack, shift 11');
  // Sustain level 7: 0x4000. Decay shift 0, -8 << 11 scaled by the level: one step,
  // 32767 -> 16383. Then the curve is 'exp'.
  eq(A(0x0007, 0), { attack: 3, decay: 1, sustain: 16384, release: 1, curve: 'exp' });
  // Exponential release, shift 0, halves the level: 15 steps from 32767 to 0.
  eq(A(0x000f, 0x0020), { attack: 3, decay: 0, sustain: 32767, release: 15, curve: 'exp' });
  // Shift 31 waits past the cap for its first step.
  eq(A(0x7c0f, 0).attack, ADSR_MAX_SAMPLES, 'slowest attack: the cap');
  throws(() => A(0x10000, 0), /adsr1 65536: 0\.\.0xffff/);
  throws(() => A(0, -1), /adsr2 -1/);
  throws(() => A(0.5, 0), /adsr1 0\.5/);
  // Every rate of each field: a valid Adsr, and a slower shift never gives a shorter time.
  const field = (k, regs) => regs.map(([a1, a2]) => A(a1, a2)[k]);
  const rising = (xs, m) =>
    ok(
      xs.every((x, i) => i === 0 || x >= xs[i - 1]),
      m,
    );
  for (const mode of [0, 0x8000]) {
    const atk = field(
      'attack',
      [...Array(32).keys()].map((sh) => [mode | (sh << 10) | 0x30f, 0]),
    );
    rising(atk, `attack ${mode ? 'exp' : 'linear'} grows with the shift`);
  }
  rising(
    field(
      'decay',
      [...Array(16).keys()].map((sh) => [(sh << 4) | 3, 0]),
    ),
    'decay',
  );
  for (const mode of [0, 0x20])
    rising(
      field(
        'release',
        [...Array(32).keys()].map((sh) => [3, mode | sh]),
      ),
      'release',
    );
  for (let a1 = 0; a1 <= 0xffff; a1 += 257)
    for (let a2 = 0; a2 <= 0xffff; a2 += 4099) checkAdsr(A(a1, a2));
  checks++;
}

console.log(`PASS poly-spu (${checks} checks)`);
