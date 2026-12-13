// @ts-check
// The sound card: poly's sound unit played through Web Audio. Each video frame the sound
// unit's mixer renders 735 stereo samples (44.1 kHz at 60 frames a second), which are
// queued a little ahead of the audio clock. The buttons key notes on; the test tune shows
// its hash, the same on every browser, and plays it.
import { SPU_RATE, SpuMixer } from '@rosie-engine/poly/audio';
import { NOTES, TUNE_FRAMES, soundUnit, tuneFrame, tuneHash } from '../present/tune.mjs';

const AHEAD = 0.08; // seconds of sound queued ahead of the clock

/** @param {string} id */
const el = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

function soundCard() {
  const spu = soundUnit(),
    mixer = new SpuMixer(spu);
  /** @type {AudioContext | null} */
  let audio = null;
  let next = 0,
    tune = -1; // the tune's frame while it plays
  const adsr = { attack: 100, decay: 3000, sustain: 16000, release: 5000 };
  const start = () => {
    audio ??= new AudioContext({ sampleRate: SPU_RATE });
    void audio.resume();
  };
  NOTES.forEach((pitch, i) =>
    el(`snd-${i}`).addEventListener('click', () => {
      start();
      spu.play(i === 3 ? 'pluck' : 'bell', { pitch, volume: 110, reverb: true, adsr });
    }),
  );
  el('snd-tune').addEventListener('click', () => {
    start();
    el('snd-hash').textContent = `Test tune hash: ${tuneHash()} (the same on every browser)`;
    for (let v = 0; v < spu.voices.length; v++) spu.stop(v);
    tune = 0;
  });

  // Queues the frames the audio clock will need soon.
  return () => {
    if (!audio || audio.state !== 'running') return;
    next = Math.max(next, audio.currentTime + 0.02);
    while (next < audio.currentTime + AHEAD) {
      if (tune >= 0) tuneFrame(spu, tune++);
      if (tune >= TUNE_FRAMES) tune = -1;
      const pcm = mixer.mix(),
        frames = pcm.length >> 1,
        buf = audio.createBuffer(2, frames, SPU_RATE);
      const l = buf.getChannelData(0),
        r = buf.getChannelData(1);
      for (let i = 0; i < frames; i++) {
        l[i] = /** @type {number} */ (pcm[2 * i]) / 32768;
        r[i] = /** @type {number} */ (pcm[2 * i + 1]) / 32768;
      }
      const src = audio.createBufferSource();
      src.buffer = buf;
      src.connect(audio.destination);
      src.start(next);
      next += frames / SPU_RATE;
      spu.tick();
    }
  };
}

export { soundCard };
