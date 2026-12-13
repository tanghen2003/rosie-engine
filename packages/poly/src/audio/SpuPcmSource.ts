// A VirtualSpu as core's PcmSource, so web's PcmStreamSink can play it: render() pulls
// 44.1 kHz stereo samples, left and right apart, mixed by an SpuMixer a video frame at a
// time.
//
// The game's VirtualSpu (`live`) is never touched. Playback works on a copy of it, and the
// copy and the mixer are playback only: they are not part of the game state and not in
// any snapshot. At each frame boundary the copy takes the live state again if the game
// has reached that frame; if the audio clock runs ahead of the game, the copy goes on
// ticking from the last state, so held and looping voices carry on, and a voice keyed on
// meanwhile is heard from the next frame the game reaches, from the point it has reached
// (a voice is a function of the time since its key on).
//
// - seekMusic(track, frame): a restore or a seek. The copy takes the live state again and
//   the reverb starts empty. So unlike core's contract, the samples after a seek are not
//   exactly those that playing from frame 0 gives: the reverb's tail, about a second of
//   echo built up before the seek, is lost. The voices themselves are exact.
// - startSfx: nothing to do; the SPU's sounds are its voices, already in the state.
// - setMutedChannels(mask): bit i silences voice i (from the next frame mixed).
import type { PcmSource } from '@rosie-engine/core';
import { MixerOptions, SpuMixer } from './SpuMixer.js';
import { SPU_RATE, SPU_VOICES, VirtualSpu } from './VirtualSpu.js';

class SpuPcmSource implements PcmSource {
  readonly sampleRate = SPU_RATE;
  private readonly copy: VirtualSpu;
  private readonly mixer: SpuMixer;
  // The frame being played (interleaved, from the mixer) and how much of it is used.
  private frame: Int16Array | null = null;
  private used = 0;
  private muted = 0;

  constructor(
    readonly live: VirtualSpu,
    o: MixerOptions = {},
  ) {
    this.copy = new VirtualSpu({ fps: live.fps as 50 | 60, soundRam: live.soundRam });
    this.mixer = new SpuMixer(this.copy, o);
  }

  seekMusic(): void {
    this.mixer.reset();
    this.frame = null;
    this.sync(true);
  }

  startSfx(): void {}

  setMutedChannels(mask: number): void {
    this.muted = mask >>> 0;
  }

  render(left: Int16Array, right: Int16Array, count: number): void {
    for (let i = 0; i < count; i++) {
      if (!this.frame || this.used * 2 >= this.frame.length) this.next();
      const f = this.frame!,
        k = 2 * this.used++;
      left[i] = f[k]!;
      right[i] = f[k + 1]!;
    }
  }

  // Mixes the next frame: the one after the last, or the live one after a seek.
  private next(): void {
    if (this.frame) this.copy.tick();
    this.sync(false);
    for (let v = 0; v < SPU_VOICES; v++) if (this.muted & (1 << v)) this.copy.stop(v);
    this.frame = this.mixer.mix();
    this.used = 0;
  }

  // Takes the live state when the game has reached the copy's frame (or `always`).
  private sync(always: boolean): void {
    for (const [name, info] of this.live.sounds)
      if (!this.copy.sounds.has(name)) this.copy.load(name, info.sample);
    if (always || this.live.frame >= this.copy.frame) this.copy.restore(this.live.snapshot());
  }
}

export { SpuPcmSource };
