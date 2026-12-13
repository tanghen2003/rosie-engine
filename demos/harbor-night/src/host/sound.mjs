// @ts-check
// The sound card: poly's sound unit played through web's PcmStreamSink. The page keeps a
// VirtualSpu ticking at 60 frames a second; an SpuPcmSource mixes it for the sink, which
// pulls 44.1 kHz chunks onto Web Audio's clock, and core's AudioSync passes the unit's
// command state on, as a game's would. The buttons key notes on; the test tune shows its
// hash, the same on every browser, and plays it.
import { AudioSync } from '@rosie-engine/core';
import { SpuPcmSource } from '@rosie-engine/poly/audio';
import { PcmStreamSink } from '@rosie-engine/web';
import { NOTES, TUNE_FRAMES, soundUnit, tuneFrame, tuneHash } from '../present/tune.mjs';

const FPS = 60;

/** @param {string} id */
const el = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

function soundCard() {
  const spu = soundUnit(),
    sink = new PcmStreamSink(new SpuPcmSource(spu), { fps: FPS }),
    sync = new AudioSync(sink, FPS);
  /** @type {number | null} */
  let start = null; // when frame 0 was, in ms; null until the first button
  let tune = -1; // the tune's frame while it plays
  const adsr = { attack: 100, decay: 3000, sustain: 16000, release: 5000 };
  const unlock = () => {
    sink.unlock();
    start ??= performance.now() - spu.frame * (1000 / FPS);
  };
  NOTES.forEach((pitch, i) =>
    el(`snd-${i}`).addEventListener('click', () => {
      unlock();
      spu.play(i === 3 ? 'pluck' : 'bell', { pitch, volume: 110, reverb: true, adsr });
    }),
  );
  el('snd-tune').addEventListener('click', () => {
    unlock();
    el('snd-hash').textContent = `Test tune hash: ${tuneHash()} (the same on every browser)`;
    for (let v = 0; v < spu.voices.length; v++) spu.stop(v);
    tune = 0;
  });

  // Moves the sound unit on to the frame the clock has reached.
  return (/** @type {number} */ now) => {
    if (start === null) return;
    const target = Math.floor((now - start) / (1000 / FPS));
    // After a long pause (a hidden page), skip ahead instead of catching up.
    if (target - spu.frame > FPS) start = now - spu.frame * (1000 / FPS);
    while (spu.frame < Math.floor((now - start) / (1000 / FPS))) {
      if (tune >= 0) tuneFrame(spu, tune++);
      if (tune >= TUNE_FRAMES) tune = -1;
      spu.tick();
      sync.apply(spu.audioState());
    }
  };
}

export { soundCard };
