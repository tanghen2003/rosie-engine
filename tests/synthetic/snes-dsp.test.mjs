// Synthetic tests for @rosie-engine/snes/dsp: BRR decoding (each filter, shifts, clamping),
// the interpolation table, pitch, ADSR and GAIN envelopes, mixing and muting, snapshots,
// samples per video frame and a fixed hash of a rendered passage. The expected numbers come
// from the formulas in SnesBrr.ts / SnesDspEnvelope.ts, written out again here.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import {
  SnesDsp,
  SnesEnvelope,
  SnesEcho,
  SNES_DSP_RATE,
  SNES_DSP_GAUSS,
  RATE_PERIOD,
  adsrBytes,
  brrHeader,
  brrSample,
  decodeBrrBlock,
  decodeBrr,
  dspSamplesForFrame,
} from '@rosie-engine/snes/dsp';

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};
const ok = (c, msg) => {
  assert.ok(c, msg);
  checks++;
};

// A BRR block from a header and 16 nibble values (-8..7).
const block = (header, nibbles) => [
  header,
  ...Array.from({ length: 8 }, (_, i) => ((nibbles[i * 2] & 15) << 4) | (nibbles[i * 2 + 1] & 15)),
];
const head = (shift, filter, loop = false, end = false) =>
  (shift << 4) | (filter << 2) | (loop ? 2 : 0) | (end ? 1 : 0);
const wrap15 = (s) => ((Math.max(-32768, Math.min(32767, s)) & 0x7fff) ^ 0x4000) - 0x4000;

// ---- BRR ----
eq(brrHeader(0xc7), { shift: 12, filter: 1, loop: true, end: true });
eq(brrSample(1, 12, 0, 0, 0), 2048);
eq(brrSample(-8, 12, 0, 0, 0), -16384);
eq(brrSample(-1, 0, 0, 0, 0), -1, '(-1 << 0) >> 1');
eq([brrSample(-1, 13, 0, 0, 0), brrSample(5, 15, 0, 0, 0)], [-2048, 0], 'shifts 13-15');
for (const [p1, p2] of [
  [1000, -300],
  [-777, 2048],
  [12000, 9000],
]) {
  eq(brrSample(0, 0, 1, p1, p2), p1 + Math.floor(-p1 / 16), `filter 1 (${p1})`);
  eq(
    brrSample(0, 0, 2, p1, p2),
    wrap15(2 * p1 + Math.floor((-3 * p1) / 32) - p2 + Math.floor(p2 / 16)),
    `filter 2 (${p1}, ${p2})`,
  );
  eq(
    brrSample(0, 0, 3, p1, p2),
    wrap15(2 * p1 + Math.floor((-13 * p1) / 64) - p2 + Math.floor((3 * p2) / 16)),
    `filter 3 (${p1}, ${p2})`,
  );
}
eq(brrSample(7, 12, 1, 16383, 0), wrap15(14336 + 16383 - 1024), 'wraps to 15 bits');
eq(brrSample(7, 12, 2, 16383, -16384), wrap15(32767), 'clamps before wrapping');
{
  const hist = new Int32Array(2),
    out = new Int16Array(16);
  const nib = [1, 2, 3, -1, -2, 0, 7, -8, 0, 0, 0, 0, 0, 0, 0, 1];
  eq(decodeBrrBlock(block(head(4, 0), nib), 0, hist, out, 0), head(4, 0));
  eq(
    Array.from(out),
    nib.map((n) => (n << 4) >> 1),
    'filter 0 block',
  );
  eq(Array.from(hist), [8, 0], 'history is the last two samples');
  const pcm = decodeBrr([...block(head(12, 0), nib), ...block(head(12, 0, false, true), nib), 9]);
  eq(pcm.length, 32, 'stops at the end flag');
  eq(pcm[0], 2048 * 2, 'played doubled');
}

// ---- interpolation table ----
for (let p = 0; p < 256; p++) {
  const w = SNES_DSP_GAUSS.subarray(p * 4, p * 4 + 4);
  if (w[0] + w[1] + w[2] + w[3] !== 2048)
    assert.fail(`phase ${p} sums to ${w.reduce((a, b) => a + b)}`);
}
checks++;
eq(SNES_DSP_GAUSS[0], SNES_DSP_GAUSS[2], 'phase 0 is symmetric');
ok(SNES_DSP_GAUSS[1] > 1200 && SNES_DSP_GAUSS[0] > 300, 'centre and neighbour weights');

// ---- envelopes ----
function stepsUntil(env, bytes, done, max = 1 << 20) {
  let t = 0;
  while (!done(env) && t < max) env.step(bytes[0], bytes[1], bytes[2] ?? 0, t++);
  return t;
}
{
  const e = new SnesEnvelope();
  const [a1, a2] = adsrBytes({ attack: 15, decay: 0, sustainLevel: 7, sustainRate: 0 });
  e.keyOn();
  eq(
    stepsUntil(e, [a1, a2], (x) => x.mode !== 'attack'),
    2,
    'attack 15: two steps of 1024',
  );
  eq(e.level, 0x7ff);
  e.step(a1, a2, 0, RATE_PERIOD[16] * 5);
  eq([e.mode, e.level], ['sustain', 0x7ff - 8], 'decay to sustain level 7 at once');
  e.keyOff();
  eq(
    stepsUntil(e, [a1, a2], (x) => x.level === 0),
    Math.ceil((0x7ff - 8) / 8),
    'release: 8 per sample',
  );
}
{
  const e = new SnesEnvelope();
  const [a1, a2] = adsrBytes({ attack: 0, decay: 7, sustainLevel: 3, sustainRate: 31 });
  e.keyOn();
  const t = stepsUntil(e, [a1, a2], (x) => x.mode !== 'attack');
  eq(t, 63 * 2048 + 1, 'attack 0: 64 steps of 32, every 2048 samples, past 0x7ff');
  eq(e.level, 0x7ff, 'attack clamps at 0x7ff');
  const d = stepsUntil(e, [a1, a2], (x) => x.mode === 'sustain');
  ok(d > 0 && e.level >> 8 <= 3, 'decay stops at the sustain level');
  stepsUntil(e, [a1, a2], (x) => x.level === 0);
  eq(e.level, 0, 'sustain rate 31 decays to silence');
}
{
  const e = new SnesEnvelope();
  e.keyOn();
  e.step(0, 0, 0x40, 0);
  eq(e.level, 0x400, 'direct gain');
  e.level = 0;
  stepsUntil(e, [0, 0, 0xc0 | 31], (x) => x.level >= 0x600);
  eq(e.level, 0x600, 'linear up: 32 a sample');
  e.level = 0x5f0;
  e.step(0, 0, 0xe0 | 31, 1);
  e.step(0, 0, 0xe0 | 31, 2);
  eq(e.level, 0x5f0 + 32 + 8, 'bent up: 8 past 0x600');
  e.level = 0x7ff;
  e.step(0, 0, 0xa0 | 31, 3);
  eq(e.level, 0x7ff - 8, 'exponential down');
  e.step(0, 0, 0x80 | 31, 4);
  eq(e.level, 0x7ff - 8 - 32, 'linear down');
  e.level = 100;
  e.step(0, 0, 0xc0 | 0, 5);
  eq(e.level, 100, 'rate 0 never steps');
}

// ---- a DSP with two samples ----
const SQUARE = block(
  head(10, 0, true, true),
  [7, 7, 7, 7, 7, 7, 7, 7, -8, -8, -8, -8, -8, -8, -8, -8],
);
// A one-shot: a block of sound, then an end block (end without loop), which is never
// heard: the voice stops when its header is decoded.
const ONESHOT = [
  ...block(head(11, 0), [1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2, 1, 0, -1, -2]),
  ...block(head(11, 0, false, true), Array(16).fill(7)),
];
const ENDONLY = block(head(11, 0, false, true), Array(16).fill(7));
function dspWithSamples() {
  const dsp = new SnesDsp();
  dsp.dir = 2;
  dsp.writeAram(0x1000, SQUARE);
  dsp.writeAram(0x1100, ONESHOT);
  dsp.writeAram(0x1200, ENDONLY);
  dsp.setSample(0, 0x1000);
  dsp.setSample(1, 0x1100);
  dsp.setSample(2, 0x1200);
  for (const v of dsp.voices) Object.assign(v.regs, { volLeft: 127, volRight: 127, gain: 0x7f });
  return dsp;
}
{
  const dsp = dspWithSamples();
  eq(dsp.sampleAddress(1), { start: 0x1100, loop: 0x1100 });
  // Pitch: a 16-sample one-shot ends after 16 output samples at 0x1000, 8 at 0x2000.
  const L = new Int16Array(64),
    R = new Int16Array(64);
  for (const [pitch, n] of [
    [0x1000, 16],
    [0x2000, 8],
    [0x0800, 32],
  ]) {
    dsp.voices[0].regs.sample = 1;
    dsp.voices[0].regs.pitch = pitch;
    dsp.keyOn(1);
    dsp.render(L, R, n - 1);
    eq(dsp.endx & 1, 0, `pitch ${pitch}: not ended after ${n - 1}`);
    dsp.render(L, R, 1);
    eq([dsp.endx & 1, dsp.voices[0].on], [1, false], `pitch ${pitch}: ended after ${n}`);
  }
  // A sample that is one end block is silent from key on.
  dsp.voices[0].regs.sample = 2;
  dsp.keyOn(1);
  eq([dsp.endx & 1, dsp.voices[0].on], [1, false], 'an end block alone ends at key on');
  dsp.render(L, R, 16);
  ok(
    L.subarray(0, 16).every((x) => x === 0),
    'and is not heard',
  );
  // A looping sample keeps playing.
  dsp.voices[1].regs.sample = 0;
  dsp.voices[1].regs.pitch = 0x1000;
  dsp.keyOn(2);
  dsp.render(L, R, 64);
  ok(dsp.voices[1].on && L.some((s) => s > 0) && L.some((s) => s < 0), 'loops');
  ok(
    Array.from({ length: 16 }, () => (dsp.render(L, R, 1), dsp.voices[1].interpolated())).every(
      (s) => (s & 1) === 0,
    ),
    'interpolation clears the low bit',
  );
  eq(dsp.envx(1), 0x7f, 'ENVX of full direct gain');
  // Volumes: right silent, left half.
  dsp.voices[1].regs.volRight = 0;
  dsp.voices[1].regs.volLeft = 64;
  dsp.render(L, R, 16);
  eq([R.slice(0, 16).every((s) => s === 0), L.some((s) => s !== 0)], [true, true], 'volumes');
  const saved = dsp.snapshot();
  dsp.render(L, R, 16);
  const full = Array.from(L.slice(0, 16));
  dsp.restore(saved);
  dsp.mainLeft = 64;
  dsp.render(L, R, 16);
  ok(
    full.some((s) => s !== 0) &&
      L.slice(0, 16).every((s, i) => Math.abs(s) <= (Math.abs(full[i]) * 64) / 127 + 1),
    'main volume halves the output',
  );
  dsp.muteVoices = 2;
  dsp.render(L, R, 8);
  eq(Array.from(L.slice(0, 8)), [0, 0, 0, 0, 0, 0, 0, 0], 'muted voice');
  dsp.muteVoices = 0;
  dsp.mute = true;
  dsp.render(L, R, 8);
  eq(Array.from(L.slice(0, 8)), [0, 0, 0, 0, 0, 0, 0, 0], 'FLG mute');
  dsp.keyOff(2);
  dsp.mute = false;
  dsp.render(L, R, 300);
  eq(dsp.voices[1].on, false, 'key off releases to silence');
}

// ---- determinism: a fixed passage, and snapshots in the middle ----
function passage(dsp, left, right, from, to) {
  for (let k = from; k < to; k += 100) {
    const n = Math.min(100, to - k);
    if (k % 3200 === 0) {
      const i = (k / 3200) % 8;
      const v = dsp.voices[i];
      v.regs.sample = i & 1;
      v.regs.pitch = 0x0400 + i * 0x0380;
      [v.regs.adsr1, v.regs.adsr2] = adsrBytes({
        attack: 9 + (i % 6),
        decay: i % 8,
        sustainLevel: 3,
        sustainRate: 12,
      });
      v.regs.volLeft = 100 - i * 20;
      v.regs.volRight = -60 + i * 15;
      dsp.keyOn(1 << i);
      if (i > 2) dsp.keyOff(1 << (i - 3));
    }
    dsp.render(left, right, n, k);
  }
}
{
  const N = SNES_DSP_RATE;
  const a = dspWithSamples(),
    L = new Int16Array(N),
    R = new Int16Array(N);
  passage(a, L, R, 0, N);
  const hash = fnv32(new Uint8Array(L.buffer)) + fnv32(new Uint8Array(R.buffer));
  ok(
    L.filter((s) => s !== 0).length > N / 2 && R.some((s, i) => s !== L[i]),
    'sound in both channels',
  );
  eq(hash, 'f6d3e5f5847c90b3', 'fixed hash of one second');
  const b = dspWithSamples(),
    L2 = new Int16Array(N),
    R2 = new Int16Array(N);
  passage(b, L2, R2, 0, 12800);
  const c = new SnesDsp();
  c.restore(JSON.parse(JSON.stringify(b.snapshot())));
  passage(c, L2, R2, 12800, N);
  eq(
    [fnv32(new Uint8Array(L2.buffer)), fnv32(new Uint8Array(R2.buffer))],
    [fnv32(new Uint8Array(L.buffer)), fnv32(new Uint8Array(R.buffer))],
    'restored mid-way: the same samples',
  );
  assert.throws(() => c.restore({ ...b.snapshot(), aram: [] }), RangeError);
  checks++;
}

// ---- echo ----
{
  const aram = new Uint8Array(0x10000),
    out = new Int32Array(2);
  const e = new SnesEcho();
  Object.assign(e.regs, { start: 0x40, delay: 1, volLeft: 127, volRight: 64, write: true });
  e.regs.fir = [0, 0, 0, 0, 0, 0, 0, 64];
  const got = [];
  let written = -1;
  for (let t = 0; t < 1100; t++) {
    e.step(aram, t === 0 ? 10001 : 0, t === 0 ? -4000 : 0, out);
    if (t === 0) written = aram[0x4000] | (aram[0x4001] << 8);
    if (out[0] || out[1]) got.push([t, out[0], out[1]]);
  }
  eq(
    got,
    [[512, (5000 * 127) >> 7, (-2000 * 64) >> 7]],
    'one echo after 512 samples (delay 1 = 16 ms), read back halved, no feedback',
  );
  eq(written, 10000, 'written to audio RAM, even');
  e.regs.feedback = 64;
  const aram2 = new Uint8Array(0x10000),
    e2 = new SnesEcho();
  Object.assign(e2.regs, { ...e.regs, fir: [...e.regs.fir] });
  const echoes = [];
  for (let t = 0; t < 1600; t++) {
    e2.step(aram2, t === 0 ? 10000 : 0, 0, out);
    if (out[0]) echoes.push([t, out[0]]);
  }
  eq(
    echoes,
    [
      [512, (5000 * 127) >> 7],
      [1024, (((((5000 * 64) >> 7) & ~1) >> 1) * 127) >> 7],
      [1536, (((((1250 * 64) >> 7) & ~1) >> 1) * 127) >> 7],
    ],
    'feedback repeats the echo, each time quieter',
  );
  // FIR: all taps, clamped.
  const e3 = new SnesEcho();
  Object.assign(e3.regs, { start: 0x10, delay: 0, volLeft: 127, write: true });
  e3.regs.fir = [127, 127, 127, 127, 127, 127, 127, 127];
  const aram3 = new Uint8Array(0x10000);
  for (let t = 0; t < 12; t++) e3.step(aram3, 30000, 0, out);
  {
    // Taps 0..6 wrap at 16 bits, tap 7 is added with clamping, the low bit is cleared.
    const { hist, at } = e3.snapshot();
    let w = 0;
    for (let i = 0; i < 7; i++) w += (hist[((at + 1 + i) & 7) * 2] * 127) >> 6;
    w = ((w << 16) >> 16) + ((hist[at * 2] * 127) >> 6);
    const want = Math.max(-32768, Math.min(32767, w)) & ~1;
    let plain = 0;
    for (let i = 0; i < 8; i++) plain += (hist[((at + 1 + i) & 7) * 2] * 127) >> 6;
    ok(Math.max(-32768, Math.min(32767, plain)) !== e3.firLeft, 'the wrap changes the result');
    eq(e3.firLeft, want, 'FIR: seven taps wrap, the eighth clamps');
  }
  // Writes off: audio RAM is left alone.
  const e4 = new SnesEcho();
  Object.assign(e4.regs, { start: 0x10, delay: 2, volLeft: 127 });
  const aram4 = new Uint8Array(0x10000);
  for (let t = 0; t < 100; t++) e4.step(aram4, 30000, 30000, out);
  ok(
    aram4.every((b) => b === 0),
    'no writes with FLG echo writes off',
  );
  const back = new SnesEcho();
  back.restore(JSON.parse(JSON.stringify(e2.snapshot())));
  const o1 = new Int32Array(2),
    o2 = new Int32Array(2),
    a1 = aram2.slice(),
    a2 = aram2.slice();
  let same = true;
  for (let t = 0; t < 600; t++) {
    e2.step(a1, 0, 0, o1);
    back.step(a2, 0, 0, o2);
    same &&= o1[0] === o2[0] && o1[1] === o2[1];
  }
  ok(same, 'echo snapshot');
}
// Echo through the DSP: only voices with EON reach it.
{
  const N = 2000;
  const run = (eon) => {
    const dsp = dspWithSamples();
    Object.assign(dsp.echo.regs, {
      start: 0x80,
      delay: 1,
      volLeft: 127,
      volRight: 127,
      write: true,
    });
    dsp.echoOn = eon;
    dsp.voices[0].regs.sample = 1;
    dsp.voices[0].regs.pitch = 0x1000;
    dsp.keyOn(1);
    const L = new Int16Array(N),
      R = new Int16Array(N);
    dsp.render(L, R, N);
    return L;
  };
  const dry = run(0),
    wet = run(1);
  eq(Array.from(wet.slice(0, 512)), Array.from(dry.slice(0, 512)), 'same until the echo arrives');
  ok(dry.slice(520, 560).every((s) => s === 0) && wet.slice(512, 560).some((s) => s !== 0), 'echo');
}

// Samples and the echo buffer share audio RAM: a buffer over a sample overwrites it.
{
  const dsp = dspWithSamples();
  const before = dsp.aram.slice(0x1000, 0x1009);
  Object.assign(dsp.echo.regs, { start: 0x10, delay: 1, feedback: 0, write: true });
  dsp.echoOn = 1;
  Object.assign(dsp.voices[0].regs, { sample: 1, pitch: 0x1000 });
  dsp.keyOn(1);
  dsp.render(new Int16Array(4), new Int16Array(4), 4);
  ok(
    dsp.aram.slice(0x1000, 0x1009).some((b, i) => b !== before[i]),
    'the echo overwrote the square sample',
  );
}

// ---- noise and pitch modulation ----
{
  const dsp = dspWithSamples();
  const L = new Int16Array(400),
    R = new Int16Array(400);
  const v = dsp.voices[0];
  Object.assign(v.regs, { sample: 0, pitch: 0x1000 });
  dsp.keyOn(1);
  dsp.noiseOn = 1;
  dsp.noiseRate = 0;
  dsp.render(L, R, 50);
  eq(
    new Set(L.slice(1, 50)).size,
    1,
    'noise at rate 0 holds one value (after the first sample, at level 0)',
  );
  dsp.noiseRate = 31;
  dsp.render(L, R, 400);
  ok(new Set(L).size > 100, 'noise at rate 31 changes every sample');
  const snap = dsp.snapshot();
  const again = new SnesDsp();
  again.restore(JSON.parse(JSON.stringify(snap)));
  const L2 = new Int16Array(400),
    R2 = new Int16Array(400);
  dsp.render(L, R, 400);
  again.render(L2, R2, 400);
  eq(Array.from(L2), Array.from(L), 'noise continues the same after a snapshot');
}
{
  // Voice 1 modulated by voice 0: with voice 0 silent nothing changes; playing, the
  // one-shot on voice 1 ends at a different time.
  const endAt = (play0, pmon) => {
    const dsp = dspWithSamples();
    dsp.pitchMod = pmon;
    Object.assign(dsp.voices[0].regs, { sample: 0, pitch: 0x0800 });
    Object.assign(dsp.voices[1].regs, { sample: 1, pitch: 0x1000 });
    dsp.keyOn(play0 ? 3 : 2);
    const L = new Int16Array(1),
      R = new Int16Array(1);
    for (let t = 1; t < 200; t++) {
      dsp.render(L, R, 1);
      if (dsp.endx & 2) return t;
    }
    return -1;
  };
  eq(endAt(false, 2), endAt(false, 0), 'no modulation from a silent voice');
  ok(endAt(true, 2) !== endAt(true, 0), 'modulation changes the pitch');
  eq(endAt(true, 1), endAt(true, 0), 'voice 0 cannot be modulated');
}
{
  // Modulation can take the pitch past 0x3fff (up to twice it): voice 1 at 0x3fff, keyed
  // on while voice 0's output is high, ends sooner when modulated.
  const endAt = (pmon) => {
    const dsp = dspWithSamples();
    dsp.pitchMod = pmon;
    Object.assign(dsp.voices[0].regs, { sample: 0, pitch: 0x0400 });
    Object.assign(dsp.voices[1].regs, { sample: 1, pitch: 0x3fff });
    const L = new Int16Array(16),
      R = new Int16Array(16);
    dsp.keyOn(1);
    dsp.render(L, R, 16);
    ok(dsp.voices[0].out > 4096, 'voice 0 is loud');
    dsp.keyOn(2);
    for (let t = 1; t < 20; t++) {
      dsp.render(L, R, 1);
      if (dsp.endx & 2) return t;
    }
    return -1;
  };
  ok(endAt(2) < endAt(0), 'modulated pitch above 0x3fff');
}

// ---- samples per video frame ----
{
  const counts = Array.from({ length: 10 }, (_, n) => dspSamplesForFrame(n));
  ok(
    counts.every((n) => n === 532 || n === 533),
    'NTSC: 532 or 533',
  );
  let sum = 0;
  for (let n = 0; n < 600988; n++) sum += dspSamplesForFrame(n);
  eq(sum, 32000 * 10000, 'exact over 10000 seconds');
  eq(dspSamplesForFrame(0, 50, 1) * 50, 32000, 'PAL-like 50 Hz: 640');
}

console.log(`PASS snes dsp (${checks} checks)`);
