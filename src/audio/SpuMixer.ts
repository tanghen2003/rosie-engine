// Turns a VirtualSpu's state into sound: each video frame, one frame's worth of 44.1 kHz
// stereo 16-bit samples (735 at 60 frames a second, 882 at 50), interleaved left, right.
// Integer only, so the same state gives the same samples on every engine; tests hash them.
//
// A voice's sound at any moment is worked out from the state alone: its sample position
// from the samples elapsed since key on (or since its last pitch change) and the pitch,
// its level from the envelope
// (SpuEnvelope). Samples are decoded once, on first use, and kept: a loop plays the
// decoded samples again. So the mixer has no voice state to lose; only the reverb's delay
// lines carry over between frames, and they are cleared when the frames do not follow on
// (a restore, a seek), which cuts a reverb tail short but changes nothing else.
//
// mix() renders spu.frame; calling it again for the same frame returns the same samples.
import { decodeAdpcm } from './BlockAdpcm.js';
import { envelopeAt } from './SpuEnvelope.js';
import { SpuReverb } from './SpuReverb.js';
import { SoundInfo, SpuVoice, VirtualSpu, pitchStep } from './VirtualSpu.js';

type MixerOptions = {
  // 'nearest' sample (the default; crisp, aliased) or 'linear' between two.
  interpolation?: 'nearest' | 'linear';
};

const clamp16 = (v: number) => (v < -32768 ? -32768 : v > 32767 ? 32767 : v);

class SpuMixer {
  readonly interpolation: 'nearest' | 'linear';
  private readonly decoded = new Map<string, Int16Array>();
  private readonly out: Int16Array;
  private readonly left: Int32Array;
  private readonly right: Int32Array;
  private readonly send: Int32Array;
  private reverb: SpuReverb | null = null;
  private lastFrame = -1;
  // The unit's change count at the last mix: the same frame mixes again when it moved.
  private lastChanges = -1;

  constructor(
    readonly spu: VirtualSpu,
    o: MixerOptions = {},
  ) {
    this.interpolation = o.interpolation ?? 'nearest';
    if (this.interpolation !== 'nearest' && this.interpolation !== 'linear')
      throw new RangeError(`interpolation ${String(this.interpolation)}`);
    const n = spu.samplesPerFrame;
    this.out = new Int16Array(n * 2);
    [this.left, this.right, this.send] = [new Int32Array(n), new Int32Array(n), new Int32Array(n)];
  }

  // The samples of the current frame (the array is reused by the next call). Mixing the
  // same frame again gives the same samples, unless the state changed meanwhile (a voice
  // keyed on or off, a restore): then the frame is mixed again from the reverb as it was
  // before the frame.
  mix(): Int16Array {
    const spu = this.spu,
      frame = spu.frame;
    if (frame === this.lastFrame && spu.changes === this.lastChanges) return this.out;
    this.updateReverb(frame);
    this.lastChanges = spu.changes;
    this.left.fill(0);
    this.right.fill(0);
    this.send.fill(0);
    for (const v of spu.voices) if (v) this.addVoice(v, spu.sounds.get(v.sound)!, frame);
    this.finish();
    this.lastFrame = frame;
    return this.out;
  }

  // Forgets the reverb's tail (the next mix starts it empty).
  reset(): void {
    this.reverb?.clear();
    this.lastFrame = -1;
  }

  // Keeps the reverb in step with the state: made or dropped when the settings change,
  // back to the frame's start when it is mixed again, emptied when this frame does not
  // follow the last one mixed. Then marks the frame's start.
  private updateReverb(frame: number): void {
    const r = this.spu.reverb;
    if (!r) this.reverb = null;
    else if (!this.reverb || !sameReverb(this.reverb.settings, r))
      this.reverb = new SpuReverb({ ...r });
    else if (frame === this.lastFrame) this.reverb.rewind();
    else if (frame !== this.lastFrame + 1) this.reverb.clear();
    this.reverb?.mark();
  }

  // Adds one voice's samples for `frame` to the sums.
  private addVoice(v: Readonly<SpuVoice>, info: SoundInfo, frame: number): void {
    const n = this.spu.samplesPerFrame,
      pcm = this.pcm(v.sound, info),
      step = pitchStep(v.pitch, info.sample.rate),
      t0 = (frame - v.on) * n,
      segAt = v.seg?.at ?? 0,
      segPos = v.seg?.pos ?? 0,
      off = v.off === null ? null : (v.off - v.on) * n,
      [vl, vr] = v.volume,
      linear = this.interpolation === 'linear';
    for (let i = 0; i < n; i++) {
      const t = t0 + i,
        env = envelopeAt(v.adsr, t, off);
      if (!env) continue;
      // Past 2^31 a shift would wrap: divide instead.
      const pos = segPos + (t - segAt) * step,
        whole = Math.floor(pos / 4096),
        at = place(whole, info);
      if (at < 0) break;
      let s = pcm[at]!;
      if (linear) {
        const next = place(whole + 1, info);
        s += (((next < 0 ? 0 : pcm[next]!) - s) * (pos - whole * 4096)) >> 12;
      }
      const x = (s * env) >> 15;
      this.left[i]! += (x * vl) >> 7;
      this.right[i]! += (x * vr) >> 7;
      if (v.reverb) this.send[i]! += (x * (vl + vr)) >> 8;
    }
  }

  // Adds the reverb and writes the clamped, interleaved output.
  private finish(): void {
    const rv = this.reverb,
      mix = this.spu.reverb?.mix ?? 0;
    for (let i = 0; i < this.left.length; i++) {
      const wet = rv ? (rv.step(this.send[i]!) * mix) >> 7 : 0;
      this.out[i * 2] = clamp16(this.left[i]! + wet);
      this.out[i * 2 + 1] = clamp16(this.right[i]! + wet);
    }
  }

  private pcm(name: string, info: SoundInfo): Int16Array {
    let p = this.decoded.get(name);
    if (!p) this.decoded.set(name, (p = decodeAdpcm(info.sample.data)));
    return p;
  }
}

// Sample index `i` of a sound, following its loop; -1 past the end of one that does not
// loop.
function place(i: number, info: SoundInfo): number {
  if (i < info.length) return i;
  if (info.loopStart < 0) return -1;
  return info.loopStart + ((i - info.loopStart) % (info.length - info.loopStart));
}

const sameReverb = (a: Readonly<{ bytes: number; feedback: number; mix: number }>, b: typeof a) =>
  a.bytes === b.bytes && a.feedback === b.feedback && a.mix === b.mix;

export { SpuMixer, MixerOptions };
