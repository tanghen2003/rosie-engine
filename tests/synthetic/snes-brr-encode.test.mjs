// Synthetic tests for the build-time side of SNES samples (@rosie-engine/snes/dsp):
// encodeBrr (accuracy, determinism, block flags, loop rules), resamplePcm, readWav, the
// audio RAM budget report and the rosie-brr command. Signals are generated here.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fnv32 } from '@rosie-engine/core';
import {
  encodeBrr,
  decodeBrr,
  brrHeader,
  resamplePcm,
  readWav,
  snesAramReport,
  snesAramLayout,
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
const throws = (fn, re, msg) => {
  assert.throws(fn, re, msg);
  checks++;
};

// A sine-ish test tone and a noisy one (tests may use Math; the engine code does not).
const tone = Int16Array.from({ length: 1000 }, (_, i) =>
  Math.round(12000 * Math.sin((i * 2 * Math.PI) / 50)),
);
let seed = 12345;
const noisy = Int16Array.from({ length: 512 }, () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return ((seed >> 8) % 20000) - 10000;
});
const rms = (a, b) => {
  let sq = 0;
  for (let i = 0; i < a.length; i++) sq += (a[i] - b[i]) ** 2;
  return Math.sqrt(sq / a.length);
};
const headers = (brr) => Array.from({ length: brr.length / 9 }, (_, b) => brrHeader(brr[b * 9]));

// ---- encodeBrr ----
{
  const brr = encodeBrr(tone);
  eq(brr.length, Math.ceil(1000 / 16) * 9, 'whole blocks, last one padded');
  const back = decodeBrr(brr);
  eq(back.length, 63 * 16);
  ok(rms(tone, back) < 120, `tone round trip error ${rms(tone, back)}`);
  ok(rms(noisy, decodeBrr(encodeBrr(noisy))) < 1500, 'noise round trip error');
  const hs = headers(brr);
  ok(
    hs.every((h, i) => h.end === (i === hs.length - 1)),
    'end flag on the last block only',
  );
  ok(
    hs.every((h) => !h.loop),
    'no loop flags without loopStart',
  );
  eq(hs[0].filter, 0, 'first block uses filter 0');
  ok(
    hs.some((h) => h.filter > 0),
    'later blocks use prediction',
  );
  eq(fnv32(encodeBrr(tone)), fnv32(brr), 'same input, same bytes');
  eq(fnv32(brr), '5c72238c', 'fixed hash of the tone');
  // Silence encodes to silent blocks; empty input gives one silent block.
  const quiet = encodeBrr(new Int16Array(32));
  eq(decodeBrr(quiet), new Int16Array(32));
  eq(encodeBrr([]).length, 9);
  eq(decodeBrr(encodeBrr([])), new Int16Array(16));
  // Loud input stays in range (no wrap to the other sign).
  const square = Int16Array.from({ length: 64 }, (_, i) => (i & 8 ? 32767 : -32768));
  ok(rms(square, decodeBrr(encodeBrr(square))) < 2000, 'full-scale square');
}

// ---- loops ----
{
  const brr = encodeBrr(tone, { loopStart: 320 });
  const hs = headers(brr);
  ok(
    hs.every((h) => h.loop),
    'loop flag on every block',
  );
  eq(hs[20].filter, 0, 'the loop block uses filter 0');
  ok(hs[hs.length - 1].end);
  throws(() => encodeBrr(tone, { loopStart: 100 }), /loop start 100 is not a multiple of 16/);
  throws(() => encodeBrr(tone, { loopStart: -16 }), /loop start -16/);
  throws(() => encodeBrr(tone, { loopStart: 1008 }), /past the end \(1000 samples\)/);
  throws(
    () => encodeBrr(tone.subarray(0, 992), { loopStart: 992 }),
    /past the end \(992/,
    'an empty loop',
  );
  // A loop that does not end on a block is repeated until it does, not padded: the 680
  // samples of 320..999 twice (1360, a multiple of 16), and the stream ends on tone[999],
  // which the loop start follows as in the input.
  eq(hs.length, (320 + 680 * 2) / 16, 'the loop repeated to a block boundary');
  const back = decodeBrr(brr);
  const unrolled = Int16Array.from({ length: 1680 }, (_, i) =>
    i < 1000 ? tone[i] : tone[320 + ((i - 1000) % 680)],
  );
  ok(rms(unrolled, back) < 300, 'the decoded stream is the loop repeated');
  eq(headers(encodeBrr(tone.subarray(0, 992), { loopStart: 320 })).length, 62, 'whole loop: as is');
}

// ---- resamplePcm ----
{
  const ramp = Int16Array.from({ length: 100 }, (_, i) => i * 100);
  eq(
    resamplePcm(ramp, 2, 1),
    Int16Array.from({ length: 50 }, (_, i) => i * 200),
    'halving',
  );
  eq(resamplePcm(ramp, 1, 1), ramp, 'same rate');
  const up = resamplePcm(ramp, 1, 2);
  eq(up.length, 200);
  eq([up[0], up[1], up[2], up[3]], [0, 50, 100, 150], 'linear in between');
  eq(up[199], 9900, 'holds the last sample');
  eq(resamplePcm(ramp, 44100, 32000).length, 72);
  eq(resamplePcm(new Int16Array(10).fill(-7), 3, 2), new Int16Array(6).fill(-7));
  throws(() => resamplePcm(ramp, 0, 1), /sample rates 0 -> 1/);
  throws(() => resamplePcm(ramp, 1.5, 1), /sample rates/);
}

// ---- readWav ----
const wav = ({
  rate = 22050,
  channels = 1,
  bits = 16,
  frames,
  format = 1,
  sub = 1,
  extra = [],
}) => {
  const data = new Uint8Array(frames.length * channels * (bits >> 3));
  const dv = new DataView(data.buffer);
  frames.forEach((f, i) =>
    f.forEach((s, c) => {
      const at = (i * channels + c) * (bits >> 3);
      if (bits === 16) dv.setInt16(at, s, true);
      else dv.setUint8(at, s);
    }),
  );
  const chunks = [...extra];
  // WAVE_FORMAT_EXTENSIBLE: 40 bytes, the real format first in the sub-format GUID.
  const fmt = new Uint8Array(format === 0xfffe ? 40 : 16);
  const fv = new DataView(fmt.buffer);
  if (format === 0xfffe) fv.setUint16(24, sub, true);
  fv.setUint16(0, format, true);
  fv.setUint16(2, channels, true);
  fv.setUint32(4, rate, true);
  fv.setUint32(8, (rate * channels * bits) >> 3, true);
  fv.setUint16(12, (channels * bits) >> 3, true);
  fv.setUint16(14, bits, true);
  chunks.push(['fmt ', fmt], ['data', data]);
  const size = 12 + chunks.reduce((n, [, b]) => n + 8 + b.length + (b.length & 1), 0);
  const out = new Uint8Array(size);
  const ov = new DataView(out.buffer);
  const tag = (at, s) => [...s].forEach((ch, i) => (out[at + i] = ch.charCodeAt(0)));
  tag(0, 'RIFF');
  ov.setUint32(4, size - 8, true);
  tag(8, 'WAVE');
  let at = 12;
  for (const [id, b] of chunks) {
    tag(at, id);
    ov.setUint32(at + 4, b.length, true);
    out.set(b, at + 8);
    at += 8 + b.length + (b.length & 1);
  }
  return out;
};
{
  const stereo = readWav(
    wav({
      channels: 2,
      frames: [
        [1000, 3000],
        [-4, -6],
        [32767, 32767],
      ],
      extra: [['LIST', new Uint8Array(3)]],
    }),
  );
  eq(
    stereo,
    { rate: 22050, pcm: Int16Array.of(2000, -5, 32767) },
    '16-bit stereo, odd chunk skipped',
  );
  const eight = readWav(wav({ rate: 8000, bits: 8, frames: [[128], [255], [0]] }));
  eq(eight, { rate: 8000, pcm: Int16Array.of(0, 127 << 8, -32768) }, '8-bit mono');
  throws(() => readWav(new Uint8Array(20)), /not a WAV file/);
  throws(() => readWav(wav({ format: 3, frames: [] })), /only integer PCM/);
  throws(() => readWav(wav({ bits: 24, frames: [] })), /24-bit samples/);
  throws(() => readWav(wav({ channels: 0, frames: [] })), /WAV: 0 channels/);
  throws(
    () => readWav(wav({ frames: [], extra: [['fmt ', new Uint8Array(12)]] })),
    /fmt chunk is 12 bytes \(16 needed\)/,
  );
  eq(
    Array.from(readWav(wav({ format: 0xfffe, frames: [[5], [-9]] })).pcm),
    [5, -9],
    'WAVE_FORMAT_EXTENSIBLE with PCM',
  );
  throws(() => readWav(wav({ format: 0xfffe, sub: 3, frames: [] })), /only integer PCM/);
  const noData = wav({ frames: [[1]] }).subarray(0, 36);
  throws(() => readWav(noData), /no data chunk/);
}

// ---- the audio RAM budget report ----
{
  const a = { brr: new Uint8Array(27) },
    b = { brr: new Uint8Array(900) };
  const r = snesAramReport([{ instruments: { a, b } }, { instruments: { a } }], 2);
  eq(r.used, 512 + 256 + 27 + 900 + 4096);
  eq(r.free, 65536 - r.used);
  ok(r.fits);
  eq(r.free, snesAramLayout([{ instruments: { a, b } }], 2).free, 'agrees with the layout');
  eq(r.lines, [
    `audio RAM: ${r.used} of 65536 bytes used, ${r.free} free`,
    '  0x0000    512  reserved (zero page, stack)',
    '  0x0200    256  sample directory (2 of 64)',
    '  0x0300     27  a (3 blocks)',
    '  0x031b    900  b (100 blocks)',
    '  0xf000   4096  echo buffer (delay 2)',
  ]);
  const big = snesAramReport([{ instruments: { big: { brr: new Uint8Array(9 * 6000) } } }], 15);
  ok(!big.fits);
  eq(big.free, -19952, 'the same overflow snesAramLayout reports');
  eq(big.lines[0], 'audio RAM: 85488 of 65536 bytes, 19952 over');
  eq(snesAramReport([]).parts.at(-1), { name: 'echo buffer (delay 0)', start: 0xff00, bytes: 256 });
  throws(() => snesAramReport([{ instruments: { odd: { brr: [1] } } }]), /whole 9-byte blocks/);
}

// ---- the rosie-brr command ----
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rosie-brr-'));
  const bin = fileURLToPath(new URL('../../packages/snes/bin/rosie-brr.mjs', import.meta.url));
  const run = (...args) =>
    spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: 'utf8' });
  try {
    fs.writeFileSync(
      path.join(dir, 'in.wav'),
      wav({ rate: 32000, frames: Array.from(tone, (s) => [s]) }),
    );
    const r = run('in.wav', 'out/tone.brr');
    eq(r.status, 0, r.stderr);
    const bytes = new Uint8Array(fs.readFileSync(path.join(dir, 'out/tone.brr')));
    eq(fnv32(bytes), fnv32(encodeBrr(tone)), 'the command writes encodeBrr output');
    ok(
      r.stdout.startsWith(
        'out/tone.brr: 567 bytes, 63 blocks, 1000 samples at 32000 Hz; root 0x1000',
      ),
      r.stdout,
    );
    const half = run('in.wav', 'half.brr', '--rate', '16000', '--loop', '160');
    eq(half.status, 0, half.stderr);
    ok(half.stdout.includes('500 samples at 16000 Hz; root 0x800; loopBlock 10'), half.stdout);
    eq(run('in.wav').status, 2, 'usage');
    const bad = run('in.wav', 'x.brr', '--loop', '7');
    eq(bad.status, 1);
    ok(bad.stderr.startsWith('rosie-brr: loop start 7'), bad.stderr);
    ok(run('in.wav', 'x.brr', '--rate', 'fast').stderr.includes('--rate needs a whole number'));
    const zero = run('in.wav', 'x.brr', '--rate', '0');
    eq(zero.status, 1);
    ok(zero.stderr.includes('--rate needs a positive whole number'), zero.stderr);
    eq(run('missing.wav', 'x.brr').status, 1, 'unreadable input');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

console.log(`PASS snes brr encoder (${checks} checks)`);
