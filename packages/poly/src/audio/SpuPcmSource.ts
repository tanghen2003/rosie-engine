// A VirtualSpu as core's PcmSource, so web's PcmStreamSink can play it: render() pulls
// 44.1 kHz stereo samples, left and right apart, mixed by an SpuMixer a video frame at a
// time.
//
// The game's VirtualSpu (`live`) is never touched. Playback works on a copy of it, and the
// copy and the mixer are playback only: they are not part of the game state and not in
// any snapshot. The copy counts its own frames, one per frame mixed, so the reverb runs
// on without a break whatever the game's clock does. A sink renders a little ahead of the
// game (PcmStreamSink about two chunks, some six frames), and the two clocks never quite
// agree, so the copy cannot wait for the game's frame numbers. Instead, at each frame
// boundary where the live state has changed (`live.changes`), the copy takes it again,
// moved in time: each voice is placed so that it is as old, at the frame about to be
// mixed, as it was in the live state when the copy first saw it, and a release is placed
// the same way when first seen. A voice is a function of the time since its key on, so
// this plays every note whole, from its start, as soon as the copy sees it, and held and
// looping voices carry on while the game is behind or paused.
//
// - seekMusic(track, frame): a restore or a seek. Every voice is placed again, from the
//   next frame on. AudioSync calls it for every change of music (start, stop, a restore)
//   and PcmStreamSink again when the sound drifts from the music clock; the reverb's tail
//   is kept across all of them, so none cuts the echo. Core's contract lets reverb state
//   start empty after a seek; here it carries on instead, as the voices are placed anew
//   either way.
// - startSfx: nothing to do; the SPU's sounds are its voices, already in the state.
// - setMutedChannels(mask): bit i silences voice i from the next frame mixed; a held voice
//   comes back as soon as its bit is cleared.
import type { PcmSource } from '@rosie-engine/core';
import { MixerOptions, SpuMixer } from './SpuMixer.js';
import { SPU_RATE, SPU_VOICES, SpuSnapshot, VirtualSpu } from './VirtualSpu.js';

type Shift = { on: number; off: number | null };

class SpuPcmSource implements PcmSource {
  readonly sampleRate = SPU_RATE;
  private readonly copy: VirtualSpu;
  private readonly mixer: SpuMixer;
  // The frame being played (interleaved, from the mixer) and how much of it is used.
  private frame: Int16Array | null = null;
  private used = 0;
  private muted = 0;
  // live.changes when the copy last took the live state (-1: take it at the next frame).
  private seen = -1;
  // By voice order: the frames added to its key on and its release, fixed when first seen.
  private shifts = new Map<number, Shift>();

  constructor(
    readonly live: VirtualSpu,
    o: MixerOptions = {},
  ) {
    this.copy = new VirtualSpu({ fps: live.fps as 50 | 60, soundRam: live.soundRam });
    this.mixer = new SpuMixer(this.copy, o);
  }

  seekMusic(): void {
    this.shifts.clear();
    this.seen = -1;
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

  // Mixes the copy's next frame, with the live state taken if it changed.
  private next(): void {
    if (this.frame) this.copy.tick();
    this.sync();
    this.frame = this.mixAudible();
    this.used = 0;
  }

  // The frame's samples without the muted voices; the copy keeps them for later frames.
  private mixAudible(): Int16Array {
    if (!this.muted) return this.mixer.mix();
    const kept = this.copy.snapshot();
    for (let v = 0; v < SPU_VOICES; v++) if (this.muted & (1 << v)) this.copy.stop(v);
    const out = this.mixer.mix();
    this.copy.restore(kept);
    return out;
  }

  // Takes the live state, moved to the copy's frame, when it changed.
  private sync(): void {
    for (const [name, info] of this.live.sounds)
      if (!this.copy.sounds.has(name)) this.copy.load(name, info.sample);
    if (this.live.changes === this.seen) return;
    this.seen = this.live.changes;
    const s: SpuSnapshot = this.live.snapshot(),
      at = this.copy.frame,
      d = at - s.frame,
      shifts = new Map<number, Shift>();
    s.voices = s.voices.map((v) => {
      if (!v) return null;
      const k = this.shifts.get(v.order) ?? { on: d, off: null };
      if (v.off !== null) k.off ??= d;
      shifts.set(v.order, k);
      return { ...v, on: v.on + k.on, off: v.off === null ? null : v.off + k.off! };
    });
    this.shifts = shifts;
    this.copy.restore({ ...s, frame: at });
  }
}

export { SpuPcmSource };
