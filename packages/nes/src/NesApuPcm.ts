// A streaming PCM source over NesApuSynth: core's PcmSource, which web's PcmStreamSink
// plays (seekMusic, startSfx, setMutedChannels, render).
//
// It keeps a playback cursor: the music track and the sample it is at, the effect and its
// sample, the muted channels. render() mixes music and effect a frame's samples at a time
// (NesApuSynth.renderMusic / renderSfx, so a position always gives the same samples) and
// writes the same mono samples to left and right.
// - startSfx(id, framesLeft) starts the effect at its length minus framesLeft, the frames a
//   host's AudioSync still has for it; an effect that has played all its frames stops.
// - A change of muted channels applies from the next frame, or the next seekMusic
//   (re-rendering the current frame would mean replaying the score from a keyframe).
// - A triangle stopped mid-wave holds its level (a DC offset); a one-pole high-pass (about
//   37 Hz, in integers) removes it, as a TV's input does, unless `dcBlock` is false.
// This is the host side: its state is not game state and is not snapshotted.
import type { PcmSource } from '@rosie-engine/core';
import { NesApuSynth } from './NesApuSynth.js';

type NesApuPcmOptions = { dcBlock?: boolean };

// The high-pass's pole, 0.995 in Q15.
const DC_POLE = 32604;

class NesApuPcm implements PcmSource {
  readonly sampleRate: number;
  private readonly perFrame: number;
  private readonly dcBlock: boolean;
  private track: string | null = null;
  private musicAt = 0;
  private sfx: string | null = null;
  private sfxAt = 0;
  private sfxEnd = 0;
  private muted = 0;
  // The frame's music samples last rendered, and what they were rendered for.
  private musicFrame: Int16Array | null = null;
  private musicKey = '';
  private sfxFrame: Int16Array | null = null;
  private sfxKey = '';
  private lastIn = 0;
  private lastOut = 0;

  constructor(
    private readonly synth: NesApuSynth,
    options: NesApuPcmOptions = {},
  ) {
    this.sampleRate = synth.sampleRate;
    this.perFrame = synth.samplesPerFrame;
    this.dcBlock = options.dcBlock ?? true;
  }

  // Plays `track` from video frame `frame` (null: no music).
  seekMusic(track: string | null, frame: number): void {
    if (track !== null && (!Number.isInteger(frame) || frame < 0))
      throw new RangeError('music frame');
    this.track = track;
    this.musicAt = track === null ? 0 : frame * this.perFrame;
    // Render again after a seek, even to the same frame, with the channels muted now.
    this.musicKey = '';
  }

  // Plays effect `id` with `framesLeft` frames to go (null: no effect).
  startSfx(id: string | null, framesLeft: number): void {
    this.sfx = id;
    if (id === null) return;
    const frames = this.synth.sfxFrames(id);
    const left = Math.max(0, Math.min(frames, Math.round(framesLeft)));
    this.sfxAt = (frames - left) * this.perFrame;
    this.sfxEnd = frames * this.perFrame;
  }

  // Music channels to silence (bit i = NES_AUDIO_CHANNELS[i]).
  setMutedChannels(mask: number): void {
    this.muted = mask & 31;
  }

  // The next `count` samples, the same in both channels.
  render(left: Int16Array, right: Int16Array, count: number): void {
    if (left.length < count || right.length < count) throw new RangeError('render buffers');
    for (let i = 0; i < count; i++) {
      let v = 0;
      if (this.track !== null) v += this.musicSample();
      if (this.sfx !== null) v += this.sfxSample();
      const out = this.dcBlock ? this.highPass(v) : v;
      left[i] = right[i] = out > 32767 ? 32767 : out < -32768 ? -32768 : out;
    }
  }

  private musicSample(): number {
    const n = this.perFrame,
      f = Math.floor(this.musicAt / n),
      key = `${this.track}@${f}`;
    if (key !== this.musicKey) {
      this.musicFrame = this.synth.renderMusic(this.track!, f, 1, this.muted);
      this.musicKey = key;
    }
    return this.musicFrame![this.musicAt++ - f * n]!;
  }

  private sfxSample(): number {
    if (this.sfxAt >= this.sfxEnd) {
      this.sfx = null;
      return 0;
    }
    const n = this.perFrame,
      f = Math.floor(this.sfxAt / n),
      key = `${this.sfx}@${f}`;
    if (key !== this.sfxKey) {
      this.sfxFrame = this.synth.renderSfx(this.sfx!, f, 1);
      this.sfxKey = key;
    }
    return this.sfxFrame![this.sfxAt++ - f * n]!;
  }

  // y = x - x' + 0.995 y', in integers.
  private highPass(x: number): number {
    const y = x - this.lastIn + Math.floor((this.lastOut * DC_POLE) / 32768);
    this.lastIn = x;
    this.lastOut = y;
    return y;
  }
}

export { NesApuPcmOptions, NesApuPcm };
