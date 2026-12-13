// @ts-check
// The sound card's sound unit (@rosie-engine/poly/audio): three sounds made in code (a
// bell, a pluck, a looping hum), encoded to block ADPCM and loaded into a VirtualSpu with
// a reverb, and a short test tune whose mixed samples hash the same on every browser.
// The game itself makes no sound; this shows the sound unit's path from samples to the
// speakers.
import { fnv32 } from '@rosie-engine/core';
import { SpuMixer, VirtualSpu, encodeAdpcm } from '@rosie-engine/poly/audio';

const RATE = 22050;

// A triangle wave of `n` samples, `period` samples a cycle, fading linearly from `amp` to
// `end` (integers only, so every engine makes the same samples).
/** @param {number} n @param {number} period @param {number} amp @param {number} end */
function tone(n, period, amp, end = 0) {
  const pcm = new Int16Array(n),
    half = period >> 1;
  for (let i = 0; i < n; i++) {
    const p = i % period,
      tri = p < half ? (p * 4 * 8192) / period - 8192 : 8192 - ((p - half) * 4 * 8192) / period,
      level = amp + Math.trunc(((end - amp) * i) / n);
    pcm[i] = Math.trunc((tri * level) >> 13);
  }
  return pcm;
}

// Two waves added: a bell's partial an octave and a fifth up, fading.
/** @param {Int16Array} a @param {Int16Array} b */
const add = (a, b) => a.map((x, i) => Math.max(-32768, Math.min(32767, x + (b[i] ?? 0))));

const SOUNDS = {
  bell: encodeAdpcm(add(tone(16000, 50, 9000), tone(16000, 17, 3000)), { rate: RATE }),
  pluck: encodeAdpcm(tone(5000, 25, 12000), { rate: RATE }),
  hum: encodeAdpcm(tone(2800, 100, 5000, 5000), { rate: RATE, loopStart: 0 }),
};

/** A sound unit with the sounds loaded and a reverb on. */
function soundUnit() {
  const spu = new VirtualSpu();
  for (const [name, sample] of Object.entries(SOUNDS)) spu.load(name, sample);
  spu.setReverb({ bytes: 32 * 1024, feedback: 90, mix: 56 });
  return spu;
}

// Pitches in 4.12 for a major chord's notes: root, third, fifth, octave.
const NOTES = [4096, 5161, 6137, 8192];
// The test tune: [frame, sound, pitch, release] keys; the hum is released at frame 150.
/** @type {[number, string, number][]} */
const TUNE = [
  [0, 'hum', 2048],
  [10, 'bell', NOTES[0]],
  [30, 'bell', NOTES[1]],
  [50, 'bell', NOTES[2]],
  [70, 'pluck', NOTES[3]],
  [80, 'pluck', NOTES[2]],
  [90, 'pluck', NOTES[1]],
  [110, 'bell', NOTES[3]],
];
const TUNE_FRAMES = 240;

// Plays frame `f` of the tune on `spu` (keys on the notes of that frame).
/** @param {VirtualSpu} spu @param {number} f */
function tuneFrame(spu, f) {
  for (const [at, sound, pitch] of TUNE)
    if (at === f)
      spu.play(sound, {
        pitch,
        volume: sound === 'hum' ? 72 : 110,
        reverb: true,
        adsr: { attack: 200, decay: 4000, sustain: 20000, release: 6000 },
      });
  if (f === 150) spu.keyOff(0);
}

// The hash of the whole tune's mixed samples: the same on every machine.
function tuneHash() {
  const spu = soundUnit(),
    mixer = new SpuMixer(spu);
  let h = '';
  for (let f = 0; f < TUNE_FRAMES; f++) {
    tuneFrame(spu, f);
    h = fnv32(new TextEncoder().encode(h + fnv32(new Uint8Array(mixer.mix().buffer))));
    spu.tick();
  }
  return h;
}

export { soundUnit, tuneFrame, tuneHash, TUNE_FRAMES, NOTES };
