// What a slot of the sound unit reads: 8 or 16-bit samples with a loop, or noise.
//
// A wave plays at 44.1 kHz on its `root` key and faster or slower on others. `root` is in
// semitones (60 is middle C) and may have parts of 1/128: a sample of middle C recorded at
// 22,050 Hz has the root 72, as it must play at half speed to sound the same.
//
// Loops, from `start` up to (not including) `end`:
// - normal: start..end again and again;
// - reverse: the first part forward to `start`, then always from the end back;
// - alternate: forward and back by turns.
// The hardware wants the sample at the loop's end to repeat the one at its start, for its
// interpolation; here the step over the edge interpolates to the sample that follows it.
//
// slotStep gives a key's speed as the hardware's octave and 10-bit fraction make it.
import { ANGLE_UNITS, fixedSin } from '@rosie-engine/core';

type SoundLoop = 'normal' | 'reverse' | 'alternate';
type SoundWave = {
  data: Int16Array | Int8Array;
  root?: number; // default 60
  loop?: SoundLoop; // default: plays once
  start?: number; // default 0
  end?: number; // default data.length
};

// A step of 1 << STEP_BITS a sample plays a wave as it is.
const STEP_BITS = 18,
  OCTAVE = 1536, // 1/128ths of a semitone
  LN2 = 0.6931471805599453;

// The 10-bit fraction for each 1/128th of a semitone in an octave: 1024 * (2^x - 1), by a
// series of + - * / alone, so it is the same in every engine.
const FRACTION = Uint16Array.from({ length: OCTAVE }, (_, i) => {
  const x = (i * LN2) / OCTAVE;
  let term = 1,
    sum = 0;
  for (let n = 1; n < 16; n++) sum += term = (term * x) / n;
  return Math.min(1023, Math.round(sum * 1024));
});

// How far a wave moves in a sample (1 << STEP_BITS: one of its own), `up` 1/128ths of a
// semitone above its root. The hardware reaches from 8 octaves below to 8 above.
function slotStep(up: number): number {
  const oct = Math.floor(up / OCTAVE);
  if (oct < -8) return 1 << (STEP_BITS - 8);
  if (oct > 7) return 2047 * (1 << 15);
  return (1024 + FRACTION[up - oct * OCTAVE]!) * (1 << (oct + 8));
}

// The sample that a wave's i-th step reads (i may be negative, as modulation moves it), or
// -1 where a wave without a loop has none.
function waveAt(w: Required<Omit<SoundWave, 'loop'>> & Pick<SoundWave, 'loop'>, i: number): number {
  const { start, end, loop } = w;
  if (i >= 0 && i < (loop === 'reverse' ? start : end)) return i;
  if (!loop) return -1;
  const n = end - start,
    round = loop === 'alternate' ? n * 2 : n;
  let k = (i - start) % round;
  if (k < 0) k += round;
  if (loop === 'normal') return start + k;
  if (loop === 'reverse') return end - 1 - k;
  return k < n ? start + k : end - 1 - (k - n);
}

// Throws unless the wave is whole; gives it with its defaults filled in.
function checkWave(name: string, w: SoundWave) {
  const { data, root = 60, loop, start = 0, end = data.length } = w;
  const bad = (what: string) => {
    throw new RangeError(`wave ${name}: ${what}`);
  };
  if (!(data instanceof Int16Array || data instanceof Int8Array) || !data.length)
    bad('needs 8 or 16-bit samples');
  if (data.length > 0x10000) bad(`${data.length} samples, 65536 at most`);
  if (!Number.isInteger(root * 128) || root < -64 || root > 192) bad(`root ${root}`);
  if (loop !== undefined && !['normal', 'reverse', 'alternate'].includes(loop))
    bad(`loop ${String(loop)}`);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > data.length)
    bad(`loop ${start}..${end} of ${data.length} samples`);
  if (end <= start) bad(`loop ${start}..${end}`);
  return { data, root, start, end, ...(loop ? { loop } : {}) };
}

// One cycle of a sine, the usual wave for FM: 1024 samples, tuned to its root (the key
// whose pitch is 44100 / 1024 Hz).
function sineWave(): SoundWave {
  const data = Int16Array.from({ length: 1024 }, (_, i) => {
    const s = fixedSin((i * ANGLE_UNITS) / 1024);
    return Math.trunc((s * 32767) / 65536);
  });
  return { data, loop: 'normal', root: 3682 / 128 };
}

export { SoundWave, SoundLoop, STEP_BITS, checkWave, sineWave, slotStep, waveAt };
