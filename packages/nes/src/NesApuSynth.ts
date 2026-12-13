// Turns the console's sound commands into PCM with the NES sound chip's rules (Apu2A03).
//
// The game's state stays VirtualApu's command model (a music track and position, one
// sound effect, the channels it owns). This is a playback side: a pure function from that
// state to samples, so it never changes a game's hash, and a rewind or restore plays the
// same sound again.
// - Music and effects are scores: register writes per video frame, as real NES sound
//   drivers write once per frame. A score may loop from a frame on; past its end without a
//   loop, it turns every channel off.
// - Music and the effect each run on a chip of their own. Music channels the effect owns
//   (mutedChannels) are silent but keep running; the effect's chip only plays its own
//   channels. The two mixes are added, so the mixer's non-linearity applies per chip.
// - Timing is locked to video frames: every frame is `samplesPerFrame` samples (by default
//   800 at 60 fps for NTSC, 960 at 50 fps for PAL: 48000 Hz), each sample the average of the
//   chip's output
//   over its share of the frame's CPU cycles (29780.5 per NTSC frame). Frame f's writes
//   happen at its first sample.
// - Seeking (a new track, a jump in position) replays the score from the last keyframe
//   (every 256 frames), so a position always gives the same samples, however it is reached.
// - Each chip's output is taken relative to the same chip at power-on (every channel off,
//   the triangle resting at level 15), so a chip that plays nothing adds 0: an effect does
//   not shift the mix by the resting triangle's level when it starts and ends.
// A triangle stopped mid-wave still holds its level, as on hardware; hosts remove that DC
// offset as a TV's high-pass does.
import { AudioCommandState } from '@rosie-engine/core';
import { Apu2A03, ApuState, ApuTarget } from './Apu2A03.js';
import { ApuRegion, FRAME_CYCLES_X2 } from './ApuTables.js';

type ApuRegisterWrite = { frame: number; target: ApuTarget; reg?: number; value: number };
type NesApuScore = { frames: number; loop?: number; writes: readonly ApuRegisterWrite[] };
type NesApuBank = {
  songs?: Readonly<Record<string, NesApuScore>>;
  sfx?: Readonly<Record<string, NesApuScore>>;
  // The DMC's sample memory, up to 16 KiB.
  dmcMemory?: Uint8Array;
};
type NesApuSynthOptions = { region?: ApuRegion; fps?: number; samplesPerFrame?: number };

// Frames between saved chip states (each a few hundred bytes).
const KEYFRAME_EVERY = 256;
const TARGETS = ['pulse1', 'pulse2', 'triangle', 'noise', 'dmc', 'status', 'frameCounter'];

// Writes grouped by score frame, after checking the score.
function scoreFrames(score: NesApuScore, name: string): ApuRegisterWrite[][] {
  const { frames, loop } = score;
  if (!Number.isInteger(frames) || frames < 1) throw new RangeError(`score ${name}: frames`);
  if (loop !== undefined && (!Number.isInteger(loop) || loop < 0 || loop >= frames))
    throw new RangeError(`score ${name}: loop must be in 0..${frames - 1}`);
  const out: ApuRegisterWrite[][] = Array.from({ length: frames }, () => []);
  score.writes.forEach((w, i) => {
    const reg = w.reg ?? 0;
    const bad =
      !Number.isInteger(w.frame) ||
      w.frame < 0 ||
      w.frame >= frames ||
      !TARGETS.includes(w.target) ||
      !Number.isInteger(reg) ||
      reg < 0 ||
      reg > 3 ||
      !Number.isInteger(w.value) ||
      w.value < 0 ||
      w.value > 255;
    if (bad) throw new RangeError(`score ${name}: write ${i}`);
    out[w.frame]!.push({ ...w, reg });
  });
  return out;
}

// One score played on a chip of its own, frame after frame, with keyframes for seeking.
class ScoreStream {
  private readonly chip: Apu2A03;
  private readonly byFrame: ApuRegisterWrite[][];
  private readonly keyframes = new Map<number, ApuState>();
  // The next frame to play.
  private frame = 0;
  // The power-on chip's output for each mute mask: what silence is.
  private readonly rest = new Int32Array(32);

  constructor(
    private readonly score: NesApuScore,
    name: string,
    region: ApuRegion,
    memory: Uint8Array | undefined,
    private readonly perFrame: number,
    private readonly cyclesX2: number,
  ) {
    this.byFrame = scoreFrames(score, name);
    this.chip = new Apu2A03(region, memory);
    this.keyframes.set(0, structuredClone(this.chip.state));
    const idle = new Apu2A03(region, memory);
    for (let m = 0; m < 32; m++) this.rest[m] = idle.level(m);
  }

  // Plays frames from..from+count-1 into out[at..], adding to what is there.
  play(from: number, count: number, mute: number, out: Int32Array, at: number): void {
    this.seek(from);
    for (let f = from; f < from + count; f++)
      this.playFrame(f, mute, out, at + (f - from) * this.perFrame);
  }

  // Brings the chip to the start of frame `to`: from where it is, or from the last keyframe
  // at or before `to` when that is nearer (or when `to` is behind).
  private seek(to: number): void {
    if (to === this.frame) return;
    let k = 0;
    for (const f of this.keyframes.keys()) if (f <= to && f > k) k = f;
    if (this.frame > to || this.frame < k) {
      this.chip.state = structuredClone(this.keyframes.get(k)!);
      this.frame = k;
    }
    while (this.frame < to) this.playFrame(this.frame, 0, null, 0);
  }

  private playFrame(f: number, mute: number, out: Int32Array | null, at: number): void {
    if (f !== this.frame) throw new Error('score stream out of step');
    if (f % KEYFRAME_EVERY === 0 && !this.keyframes.has(f))
      this.keyframes.set(f, structuredClone(this.chip.state));
    this.applyWrites(f);
    const n = this.perFrame,
      x2 = this.cyclesX2;
    const rest = this.rest[mute & 31]!;
    let g = f * n,
      c = Math.floor((x2 * g) / (2 * n));
    for (let i = 0; i < n; i++, g++) {
      const next = Math.floor((x2 * (g + 1)) / (2 * n));
      const sum = this.chip.run(next - c, mute);
      if (out) out[at + i]! += Math.floor(sum / (next - c)) - rest;
      c = next;
    }
    this.frame = f + 1;
  }

  private applyWrites(f: number): void {
    const { frames, loop } = this.score;
    let i = f;
    if (f >= frames) {
      if (loop === undefined) {
        if (f === frames) this.chip.write('status', 0, 0);
        return;
      }
      i = loop + ((f - loop) % (frames - loop));
    }
    for (const w of this.byFrame[i]!) this.chip.write(w.target, w.reg!, w.value);
  }
}

class NesApuSynth {
  readonly fps: number;
  readonly samplesPerFrame: number;
  // samplesPerFrame * fps.
  readonly sampleRate: number;
  private readonly region: ApuRegion;
  private readonly streams = new Map<string, ScoreStream>();

  constructor(
    private readonly bank: NesApuBank,
    options: NesApuSynthOptions = {},
  ) {
    this.region = options.region ?? 'ntsc';
    const pal = this.region === 'pal';
    this.fps = options.fps ?? (pal ? 50 : 60);
    this.samplesPerFrame = options.samplesPerFrame ?? (pal ? 960 : 800);
    if (this.region !== 'ntsc' && this.region !== 'pal')
      throw new RangeError(`region ${String(this.region)}`);
    if (!Number.isInteger(this.samplesPerFrame) || this.samplesPerFrame < 1)
      throw new RangeError('samplesPerFrame');
    if (!(this.fps > 0)) throw new RangeError('fps');
    this.sampleRate = this.samplesPerFrame * this.fps;
    for (const [kind, scores] of [
      ['song', bank.songs],
      ['sfx', bank.sfx],
    ] as const)
      for (const [id, s] of Object.entries(scores ?? {})) scoreFrames(s, `${kind} ${id}`);
  }

  // Music `track` from frame `fromFrame`, `frames` frames long; channels set in `mutedMask`
  // (bit i = NES_AUDIO_CHANNELS[i]) are silent.
  renderMusic(track: string, fromFrame: number, frames: number, mutedMask = 0): Int16Array {
    const out = this.buffer(fromFrame, frames);
    this.stream('song', track).play(fromFrame, frames, mutedMask & 31, out, 0);
    return clamp(out);
  }

  // Sound effect `id` from its own frame `fromFrame`, `frames` frames long.
  renderSfx(id: string, fromFrame: number, frames: number): Int16Array {
    const out = this.buffer(fromFrame, frames);
    this.stream('sfx', id).play(fromFrame, frames, 0, out, 0);
    return clamp(out);
  }

  // Length of effect `id` in frames. Request it with this many frames (playSfx) so the
  // effect starts at its first frame; otherwise its start is taken as its end minus this.
  sfxFrames(id: string): number {
    const s = this.bank.sfx?.[id];
    if (!s) throw new RangeError(`unknown sound effect ${id}`);
    return s.frames;
  }

  // One video frame of a console's sound state (music, effect and muted channels mixed).
  frame(state: AudioCommandState): Int16Array {
    const out = new Int32Array(this.samplesPerFrame);
    const m = state.music;
    if (m?.playing)
      this.stream('song', m.track).play(m.position, 1, state.mutedChannels & 31, out, 0);
    const s = state.sfx;
    if (s) {
      const at = state.frame - (s.end - this.sfxFrames(s.id));
      if (at >= 0) this.stream('sfx', s.id).play(at, 1, 0, out, 0);
    }
    return clamp(out);
  }

  private buffer(from: number, frames: number): Int32Array {
    if (!Number.isInteger(from) || from < 0) throw new RangeError('from frame');
    if (!Number.isInteger(frames) || frames < 0) throw new RangeError('frames');
    return new Int32Array(frames * this.samplesPerFrame);
  }

  private stream(kind: 'song' | 'sfx', id: string): ScoreStream {
    const key = `${kind}:${id}`;
    let s = this.streams.get(key);
    if (!s) {
      const score = (kind === 'song' ? this.bank.songs : this.bank.sfx)?.[id];
      if (!score)
        throw new RangeError(`unknown ${kind === 'song' ? 'music track' : 'sound effect'} ${id}`);
      s = new ScoreStream(
        score,
        `${kind} ${id}`,
        this.region,
        this.bank.dmcMemory,
        this.samplesPerFrame,
        FRAME_CYCLES_X2[this.region],
      );
      this.streams.set(key, s);
    }
    return s;
  }
}

function clamp(sums: Int32Array): Int16Array {
  const out = new Int16Array(sums.length);
  for (let i = 0; i < sums.length; i++) out[i] = sums[i]! > 32767 ? 32767 : sums[i]!;
  return out;
}

export { ApuRegisterWrite, NesApuScore, NesApuBank, NesApuSynthOptions, NesApuSynth };
