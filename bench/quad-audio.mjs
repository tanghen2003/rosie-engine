// Times the quad console's sound mixer: a frame (735 stereo samples) with all 32 slots busy,
// as samples, as FM, and with vibrato and the reverb. Run after `tsc -b`.
import { QuadSound, SoundMixer, sineWave } from '@rosie-engine/quad/audio';

const FRAMES = 600;
const wave = 'sine',
  envelope = { attack: 200, decay: 9000, level: 4, release: 4000 };
const PATCHES = {
  'samples, 32 notes': [{ wave, envelope, out: 3 }],
  'FM, 8 notes of 4 slots': [
    { wave, envelope, ratio: 3, out: 0 },
    { wave, envelope, by: 0, out: 0 },
    { wave, envelope, by: 2, out: 0 },
    { wave, envelope, by: [1, 2], out: 4 },
  ],
  'the same with vibrato and reverb': [
    { wave, envelope, ratio: 3, out: 0, lfo: { rate: 20, pitch: 2, level: 2 } },
    { wave, envelope, by: 0, out: 0, lfo: { rate: 20, pitch: 2, level: 2 } },
    { wave, envelope, by: 2, out: 0, lfo: { rate: 20, pitch: 2, level: 2 } },
    { wave, envelope, by: [1, 2], out: 4, effect: 4, lfo: { rate: 20, pitch: 2, level: 2 } },
  ],
};
for (const [name, patch] of Object.entries(PATCHES)) {
  const sound = new QuadSound();
  sound.load(wave, sineWave());
  sound.define('p', patch);
  if (patch[3]?.effect) sound.setReverb({ bytes: 65536, feedback: 90, mix: 60 });
  for (let i = 0; i < 32 / patch.length; i++) sound.play('p', { key: 40 + i });
  const mixer = new SoundMixer(sound),
    times = [];
  for (let f = 0; f < FRAMES; f++) {
    const t = performance.now();
    mixer.mix();
    times.push(performance.now() - t);
    sound.tick();
  }
  times.sort((a, b) => a - b);
  console.log(
    `${name}: ${times[FRAMES >> 1].toFixed(2)} ms a frame (${times[Math.floor(FRAMES * 0.95)].toFixed(2)} at p95)`,
  );
}
