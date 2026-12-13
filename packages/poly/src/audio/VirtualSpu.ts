// A 32-bit era sound unit as a command model: 24 voices that play compressed samples
// (BlockAdpcm) from a 512 KiB sound memory, each with a pitch, a stereo volume, a volume
// envelope (SpuEnvelope) and a send to the reverb. Its state is plain data counted in
// video frames, so it belongs in the game state: snapshots, hashes and replays cover it.
// SpuMixer turns that state into samples; nothing in the mixer feeds back here.
//
// - load(name, sample): puts a sample in sound memory (content, not state); past the
//   memory's size it throws, as the hardware had no more room. soundRam relaxes it.
// - play(sound, o): keys a voice on, a free one or one taken from a lower (or equal, the
//   oldest first) priority; -1 when every voice outranks the request. keyOff releases it
//   (its envelope's release), stop silences it at once.
// - setPitch / setVolume: change a sounding voice from this frame on (a sequencer's pitch
//   bend, volume and pan). The sample position carries on without a jump: the voice keeps
//   where the change happened (`seg`), counted from its key on.
// - tick(): one video frame on; voices whose sample ended, or whose release ran out, free.
// - Music: the same one-track model as the console audio of the other packages
//   (playMusic, stopMusic, a frame position), for hosts that play recorded music.
// - audioState(): the AudioCommandState shape, so core's AudioSync can drive an AudioSink
//   (one music track, the latest sound as the effect) without the mixer.
//
// Pitch is 4.12: 4096 plays a sample at the rate it was recorded at, 8192 an octave up.
// Volumes are 0..128 per side (128 is the sample as it is).
import { snapshotVersion } from '@rosie-engine/core';
import {
  ADPCM_BLOCK_BYTES,
  ADPCM_BLOCK_SAMPLES,
  ADPCM_END,
  ADPCM_FILTERS,
  ADPCM_LOOP_START,
  ADPCM_MAX_SHIFT,
  ADPCM_REPEAT,
  AdpcmSample,
} from './BlockAdpcm.js';
import { ADSR_HOLD, Adsr, checkAdsr } from './SpuEnvelope.js';

const SPU_VOICES = 24,
  SPU_RATE = 44100,
  SOUND_RAM = 512 * 1024,
  SPU_SNAPSHOT_VERSION = 1;

type SpuVoice = {
  sound: string;
  pitch: number;
  volume: [number, number];
  adsr: Adsr;
  reverb: boolean;
  priority: number;
  on: number; // the frame it was keyed on
  order: number; // how many voices were keyed on before it: the oldest has the lowest
  off: number | null; // the frame it was released, or null while held
  // The last pitch change: output samples after key on, and the sample position (4.12)
  // there. Absent: the pitch has not changed since key on.
  seg?: { at: number; pos: number };
};
type SpuPlayOptions = {
  pitch?: number;
  volume?: number | readonly [number, number];
  adsr?: Adsr;
  reverb?: boolean;
  priority?: number; // default 0
  voice?: number; // a voice to use (replacing what it plays) instead of choosing
};
type SpuReverbSettings = {
  bytes: number; // the work area in sound memory (its delay lines)
  feedback: number; // 0..127: how long the echoes last
  mix: number; // 0..128: how loud the reverb is
};
type SpuMusic = { track: string; position: number; playing: boolean };
type SpuSnapshot = {
  version: number;
  frame: number;
  keyed: number; // voices keyed on so far
  voices: (SpuVoice | null)[];
  music: SpuMusic | null;
  reverb: SpuReverbSettings | null;
  // The latest sound played, and the frame it ends (null: it loops until released).
  last: { id: string; end: number | null } | null;
};
type SpuOptions = {
  fps?: 50 | 60; // video frames a second (default 60): 882 or 735 samples a frame
  soundRam?: number; // bytes of sound memory (default 512 KiB, the hardware's)
};

// A loaded sound: its samples' count and loop, for the end of a voice.
type SoundInfo = { sample: AdpcmSample; length: number; loopStart: number };

class VirtualSpu {
  readonly fps: number;
  readonly samplesPerFrame: number;
  readonly soundRam: number;
  // Loaded sounds by name (content: not in snapshots).
  readonly sounds = new Map<string, SoundInfo>();
  private ram = 0;
  // Counts calls that change the state; not part of it (not in snapshots).
  private edits = 0;
  private s: SpuSnapshot = {
    version: SPU_SNAPSHOT_VERSION,
    frame: 0,
    keyed: 0,
    voices: new Array<SpuVoice | null>(SPU_VOICES).fill(null),
    music: null,
    reverb: null,
    last: null,
  };

  constructor(o: SpuOptions = {}) {
    this.fps = o.fps ?? 60;
    if (this.fps !== 50 && this.fps !== 60) throw new RangeError(`fps ${String(this.fps)}`);
    this.samplesPerFrame = SPU_RATE / this.fps;
    this.soundRam = o.soundRam ?? SOUND_RAM;
    if (!Number.isInteger(this.soundRam) || this.soundRam < 0)
      throw new RangeError(`sound memory ${this.soundRam}`);
  }

  get frame(): number {
    return this.s.frame;
  }
  // A number that moves whenever the state changes (play, keyOff, stop, tick, setReverb,
  // restore ...): a mixer mixes a frame again when it moved. Not saved in snapshots.
  get changes(): number {
    return this.edits;
  }
  get voices(): readonly (Readonly<SpuVoice> | null)[] {
    return this.s.voices;
  }
  get music(): Readonly<SpuMusic> | null {
    return this.s.music;
  }
  get reverb(): Readonly<SpuReverbSettings> | null {
    return this.s.reverb;
  }
  // Bytes of sound memory in use: samples and the reverb's work area.
  get ramUsed(): number {
    return this.ram + (this.s.reverb?.bytes ?? 0);
  }

  load(name: string, sample: AdpcmSample): void {
    if (this.sounds.has(name)) throw new RangeError(`sound ${name} is already loaded`);
    const d = sample.data;
    if (!d.length || d.length % ADPCM_BLOCK_BYTES)
      throw new RangeError(`sound ${name}: not whole blocks`);
    for (let o = 0; o < d.length; o += ADPCM_BLOCK_BYTES)
      if ((d[o]! & 15) > ADPCM_MAX_SHIFT || d[o]! >> 4 >= ADPCM_FILTERS)
        throw new RangeError(`sound ${name}: block ${o / ADPCM_BLOCK_BYTES} has a bad header`);
    this.claim(d.length, `sound ${name}`);
    this.ram += d.length;
    const blocks = d.length / ADPCM_BLOCK_BYTES;
    let loopStart = -1;
    const last = d[(blocks - 1) * ADPCM_BLOCK_BYTES + 1]!;
    if (last & ADPCM_END && last & ADPCM_REPEAT)
      for (let b = 0; b < blocks; b++)
        if (d[b * ADPCM_BLOCK_BYTES + 1]! & ADPCM_LOOP_START) {
          loopStart = b * ADPCM_BLOCK_SAMPLES;
          break;
        }
    this.sounds.set(name, { sample, length: blocks * ADPCM_BLOCK_SAMPLES, loopStart });
  }

  // Throws when `bytes` more would not fit in sound memory.
  private claim(bytes: number, what: string): void {
    if (this.ramUsed + bytes > this.soundRam)
      throw new RangeError(
        `sound memory full: ${what} needs ${bytes} bytes, ${this.soundRam - this.ramUsed} free`,
      );
  }

  // Turns the reverb on (or off, with null). Its work area comes out of sound memory.
  setReverb(r: SpuReverbSettings | null): void {
    if (r) {
      if (!Number.isInteger(r.bytes) || r.bytes < 64 || r.bytes % 2)
        throw new RangeError(`reverb work area ${r.bytes}`);
      if (!Number.isInteger(r.feedback) || r.feedback < 0 || r.feedback > 127)
        throw new RangeError(`reverb feedback ${r.feedback}`);
      if (!Number.isInteger(r.mix) || r.mix < 0 || r.mix > 128)
        throw new RangeError(`reverb mix ${r.mix}`);
      const old = this.s.reverb?.bytes ?? 0;
      if (this.ramUsed - old + r.bytes > this.soundRam) this.claim(r.bytes - old, 'the reverb');
    }
    this.s.reverb = r ? { ...r } : null;
    this.edits++;
  }

  play(sound: string, o: SpuPlayOptions = {}): number {
    const info = this.sounds.get(sound);
    if (!info) throw new RangeError(`no sound ${sound}`);
    const v = voiceOf(sound, o, this.s.frame, this.s.keyed);
    const i = o.voice ?? this.pick(v.priority);
    if (!Number.isInteger(i) || i < -1 || i >= SPU_VOICES) throw new RangeError(`voice ${i}`);
    if (i < 0) return -1;
    this.s.keyed++;
    this.s.voices[i] = v;
    this.edits++;
    const end = this.endFrame(v, info);
    this.s.last = { id: sound, end: Number.isFinite(end) ? end : null };
    return i;
  }

  // A free voice, else the lowest-priority one at or below `priority` (the oldest keyed on
  // among equals); -1 if none.
  private pick(priority: number): number {
    const vs = this.s.voices;
    const free = vs.indexOf(null);
    if (free >= 0) return free;
    let best = -1;
    vs.forEach((v, i) => {
      const b = best < 0 ? null : vs[best]!;
      if (v!.priority > priority) return;
      if (!b || v!.priority < b.priority || (v!.priority === b.priority && v!.order < b.order))
        best = i;
    });
    return best;
  }

  setPitch(voice: number, pitch: number): void {
    const v = this.s.voices[voice];
    if (!v) return;
    checkPitch(pitch);
    if (pitch === v.pitch) return;
    const rate = this.sounds.get(v.sound)!.sample.rate,
      at = (this.s.frame - v.on) * this.samplesPerFrame;
    v.seg = { at, pos: voicePosition(v, pitchStep(v.pitch, rate), at) };
    v.pitch = pitch;
    this.edits++;
  }

  setVolume(voice: number, volume: number | readonly [number, number]): void {
    const v = this.s.voices[voice];
    if (!v) return;
    v.volume = volumeOf(volume);
    this.edits++;
  }

  keyOff(voice: number): void {
    const v = this.s.voices[voice];
    if (v && v.off === null) {
      v.off = this.s.frame;
      this.edits++;
    }
  }

  stop(voice: number): void {
    if (voice >= 0 && voice < SPU_VOICES && this.s.voices[voice]) {
      this.s.voices[voice] = null;
      this.edits++;
    }
  }

  // The frame a voice falls silent: its sample's end (unless it loops) or its release's.
  private endFrame(v: SpuVoice, info: SoundInfo): number {
    const spf = this.samplesPerFrame,
      step = pitchStep(v.pitch, info.sample.rate);
    let end = Infinity;
    if (info.loopStart < 0) {
      const total = info.length * 4096,
        g = v.seg,
        t = g ? g.at + Math.ceil(Math.max(0, total - g.pos) / step) : Math.ceil(total / step);
      end = v.on + Math.ceil(t / spf);
    }
    if (v.off !== null) end = Math.min(end, v.off + Math.ceil(v.adsr.release / spf));
    return end;
  }

  // One video frame on: the music moves, finished voices free.
  tick(): void {
    const s = this.s;
    s.frame++;
    this.edits++;
    if (s.music?.playing) s.music.position++;
    s.voices.forEach((v, i) => {
      if (v && s.frame >= this.endFrame(v, this.sounds.get(v.sound)!)) s.voices[i] = null;
    });
  }

  playMusic(track: string, position = 0): void {
    if (!Number.isInteger(position) || position < 0) throw new RangeError('music position');
    this.s.music = { track, position, playing: true };
  }
  stopMusic(): void {
    this.s.music = null;
  }

  // The command state for core's AudioSync: the music, and the latest sound as the effect.
  audioState() {
    const s = this.s;
    const last = s.last && (s.last.end === null || s.last.end > s.frame) ? s.last : null;
    return {
      frame: s.frame,
      music: s.music,
      // A looping sound reports an end an hour of frames ahead.
      sfx: last && { id: last.id, end: last.end ?? s.frame + 3600 * this.fps },
      mutedChannels: 0,
    };
  }

  snapshot(): SpuSnapshot {
    return structuredClone(this.s);
  }
  restore(data: unknown): void {
    snapshotVersion(data, SPU_SNAPSHOT_VERSION, 'sound unit');
    const s = structuredClone(data) as SpuSnapshot;
    if (!Array.isArray(s.voices) || s.voices.length !== SPU_VOICES)
      throw new RangeError('sound unit snapshot voices');
    for (const v of s.voices)
      if (v && !this.sounds.has(v.sound))
        throw new RangeError(`sound unit snapshot: no sound ${v.sound}`);
    this.s = { ...s, version: SPU_SNAPSHOT_VERSION };
    this.edits++;
  }
}

function checkPitch(pitch: number): void {
  if (!Number.isInteger(pitch) || pitch < 1 || pitch > 16383)
    throw new RangeError(`pitch ${pitch}: an integer 1..16383 (4096 = as recorded)`);
}

// A volume option as [left, right], checked.
function volumeOf(volume: number | readonly [number, number] | undefined): [number, number] {
  const vol = typeof volume === 'number' ? [volume, volume] : (volume ?? [128, 128]);
  if (vol.length !== 2 || vol.some((x) => !Number.isInteger(x) || x < 0 || x > 128))
    throw new RangeError(`volume ${String(vol)}: one or two integers 0..128 (128 = full)`);
  return [vol[0]!, vol[1]!];
}

// The sample position (4.12) of a voice t output samples after key on, `step` its
// pitchStep.
function voicePosition(v: Readonly<SpuVoice>, step: number, t: number): number {
  const g = v.seg;
  return g ? g.pos + (t - g.at) * step : t * step;
}

// The voice a play request makes, checked.
function voiceOf(sound: string, o: SpuPlayOptions, frame: number, order: number): SpuVoice {
  const pitch = o.pitch ?? 4096;
  checkPitch(pitch);
  const adsr = { ...(o.adsr ?? ADSR_HOLD) };
  checkAdsr(adsr);
  return {
    sound,
    pitch,
    volume: volumeOf(o.volume),
    adsr,
    reverb: !!o.reverb,
    priority: o.priority ?? 0,
    on: frame,
    order,
    off: null,
  };
}

// Source samples per output sample, in 4.12: the pitch scaled by the sample's rate.
function pitchStep(pitch: number, rate: number): number {
  return Math.max(1, Math.trunc((pitch * rate) / SPU_RATE));
}

export {
  VirtualSpu,
  SpuVoice,
  SpuPlayOptions,
  SpuReverbSettings,
  SpuMusic,
  SpuSnapshot,
  SpuOptions,
  SoundInfo,
  pitchStep,
  voicePosition,
  SPU_VOICES,
  SPU_RATE,
  SOUND_RAM,
};
