// A BRR encoder, a linear resampler and a small WAV reader: the build-time half of the
// SNES sample format (SnesBrr.ts is the half the DSP plays).
//
// encodeBrr tries every filter (0..3) and shift (0..12) on each 16-sample block, picks each
// nibble greedily against the exact decoder (brrSample, history included), and keeps the
// pair with the smallest squared error. Ties go to the lower filter, then the lower shift.
// Integer maths only, so the same PCM always gives the same bytes. The first block and the
// loop block use filter 0, because the history the DSP has when it reaches them differs
// from the encoder's.
import { BRR_BLOCK_BYTES, BRR_BLOCK_SAMPLES, brrSample } from './SnesBrr.js';

type EncodeBrrOptions = {
  // Sample index the loop goes back to: a multiple of 16 (one BRR block). Without it the
  // sample plays once and the voice stops.
  loopStart?: number;
};

type BlockChoice = { error: number; header: number; nibbles: Int8Array; p1: number; p2: number };

// Encodes one block of 15-bit targets with one filter and shift, from history (p1, p2).
function tryBlock(
  target: Int32Array,
  at: number,
  filter: number,
  shift: number,
  p1: number,
  p2: number,
): BlockChoice {
  const nibbles = new Int8Array(BRR_BLOCK_SAMPLES);
  let error = 0;
  for (let i = 0; i < BRR_BLOCK_SAMPLES; i++) {
    const want = target[at + i]!;
    let best = 0,
      bestErr = Infinity,
      bestS = 0;
    for (let n = -8; n < 8; n++) {
      const s = brrSample(n, shift, filter, p1, p2);
      const e = (s - want) * (s - want);
      if (e < bestErr) {
        bestErr = e;
        best = n;
        bestS = s;
      }
    }
    nibbles[i] = best;
    error += bestErr;
    p2 = p1;
    p1 = bestS;
  }
  return { error, header: (shift << 4) | (filter << 2), nibbles, p1, p2 };
}

// The best filter and shift for one block.
function bestBlock(
  target: Int32Array,
  at: number,
  filters: number,
  p1: number,
  p2: number,
): BlockChoice {
  let best: BlockChoice | null = null;
  for (let filter = 0; filter < filters; filter++)
    for (let shift = 0; shift <= 12; shift++) {
      const c = tryBlock(target, at, filter, shift, p1, p2);
      if (!best || c.error < best.error) best = c;
    }
  return best!;
}

// With a loop, the samples to encode: the loop (loopStart to the end) repeated until it
// ends on a block boundary, at most 16 times, so the loop plays seamlessly with no padding.
function wholeLoop(pcm: ArrayLike<number>, loop: number): ArrayLike<number> {
  const len = pcm.length - loop;
  let k = 1;
  while ((len * k) % BRR_BLOCK_SAMPLES) k++;
  if (k === 1) return pcm;
  const out = new Int32Array(loop + len * k);
  for (let i = 0; i < out.length; i++) out[i] = pcm[i < loop ? i : loop + ((i - loop) % len)]!;
  return out;
}

// BRR bytes for 16-bit PCM. The last block carries the end flag. Without a loop it is
// padded with silence; with `loopStart` (a multiple of 16) the loop is repeated until it
// ends on a block boundary (see wholeLoop), every block carries the loop flag, and the
// loop block is loopStart / 16 (SnesInstrument.loopBlock).
function encodeBrr(input: ArrayLike<number>, o: EncodeBrrOptions = {}): Uint8Array {
  const loop = o.loopStart;
  if (loop !== undefined && (!Number.isInteger(loop) || loop < 0 || loop % BRR_BLOCK_SAMPLES))
    throw new RangeError(`loop start ${loop} is not a multiple of ${BRR_BLOCK_SAMPLES} samples`);
  if (loop !== undefined && loop >= input.length)
    throw new RangeError(`loop start ${loop} is past the end (${input.length} samples)`);
  const pcm = loop === undefined ? input : wholeLoop(input, loop);
  const blocks = Math.max(1, Math.ceil(pcm.length / BRR_BLOCK_SAMPLES));
  // The decoder works on 15-bit samples (played doubled), so aim at half the input.
  const target = new Int32Array(blocks * BRR_BLOCK_SAMPLES);
  for (let i = 0; i < pcm.length; i++) target[i] = Math.trunc(pcm[i]!) >> 1;
  const loopBlock = loop === undefined ? -1 : loop / BRR_BLOCK_SAMPLES;
  const out = new Uint8Array(blocks * BRR_BLOCK_BYTES);
  let p1 = 0,
    p2 = 0;
  for (let b = 0; b < blocks; b++) {
    const c = bestBlock(target, b * BRR_BLOCK_SAMPLES, b === 0 || b === loopBlock ? 1 : 4, p1, p2);
    const flags = (loop !== undefined ? 2 : 0) | (b === blocks - 1 ? 1 : 0);
    const at = b * BRR_BLOCK_BYTES;
    out[at] = c.header | flags;
    for (let i = 0; i < BRR_BLOCK_SAMPLES; i += 2)
      out[at + 1 + (i >> 1)] = ((c.nibbles[i]! & 15) << 4) | (c.nibbles[i + 1]! & 15);
    p1 = c.p1;
    p2 = c.p2;
  }
  return out;
}

// Linear resampling in integer maths (a 16.16 step), for bringing a recording down to the
// rate an instrument is played at. Output length is floor(length * to / from).
function resamplePcm(pcm: ArrayLike<number>, from: number, to: number): Int16Array {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from <= 0 || to <= 0)
    throw new RangeError(`sample rates ${from} -> ${to}`);
  const n = Math.floor((pcm.length * to) / from);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    // Position i * from / to as an index and a 16-bit fraction.
    const num = i * from;
    const idx = Math.floor(num / to);
    const frac = Math.floor(((num - idx * to) * 65536) / to);
    const a = pcm[idx]! | 0,
      b = (idx + 1 < pcm.length ? pcm[idx + 1]! : a) | 0;
    out[i] = a + Math.floor(((b - a) * frac) / 65536);
  }
  return out;
}

type WavPcm = { rate: number; pcm: Int16Array };

// Reads an uncompressed WAV (8- or 16-bit integer PCM, plain or WAVE_FORMAT_EXTENSIBLE,
// any channel count) as mono 16-bit PCM, channels averaged.
function readWav(bytes: Uint8Array): WavPcm {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE')
    throw new RangeError('not a WAV file');
  let fmt: { channels: number; rate: number; bits: number } | null = null;
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = tag(at),
      size = dv.getUint32(at + 4, true),
      body = at + 8;
    if (id === 'fmt ') fmt = wavFormat(dv, body, Math.min(size, bytes.length - body));
    else if (id === 'data') {
      if (!fmt) throw new RangeError('WAV: data before fmt');
      return { rate: fmt.rate, pcm: wavFrames(dv, body, Math.min(size, bytes.length - body), fmt) };
    }
    at = body + size + (size & 1);
  }
  throw new RangeError('WAV: no data chunk');
}

// The fmt chunk at `at` (`size` bytes): channels, rate and sample size, checked.
function wavFormat(dv: DataView, at: number, size: number) {
  if (size < 16) throw new RangeError(`WAV: fmt chunk is ${size} bytes (16 needed)`);
  let format = dv.getUint16(at, true);
  // WAVE_FORMAT_EXTENSIBLE: the real format is the first word of the sub-format GUID.
  if (format === 0xfffe && size >= 40) format = dv.getUint16(at + 24, true);
  if (format !== 1) throw new RangeError('WAV: only integer PCM is read');
  const f = {
    channels: dv.getUint16(at + 2, true),
    rate: dv.getUint32(at + 4, true),
    bits: dv.getUint16(at + 14, true),
  };
  if (f.channels < 1) throw new RangeError('WAV: 0 channels');
  if (f.rate < 1) throw new RangeError('WAV: sample rate 0');
  if (f.bits !== 8 && f.bits !== 16)
    throw new RangeError(`WAV: ${f.bits}-bit samples (8 or 16 are read)`);
  return f;
}

function wavFrames(
  dv: DataView,
  at: number,
  size: number,
  f: { channels: number; bits: number },
): Int16Array {
  const step = (f.bits >> 3) * f.channels;
  const out = new Int16Array(Math.floor(size / step));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let c = 0; c < f.channels; c++) {
      const p = at + i * step + c * (f.bits >> 3);
      sum += f.bits === 16 ? dv.getInt16(p, true) : (dv.getUint8(p) - 128) << 8;
    }
    out[i] = Math.trunc(sum / f.channels);
  }
  return out;
}

export { EncodeBrrOptions, encodeBrr, resamplePcm, WavPcm, readWav };
