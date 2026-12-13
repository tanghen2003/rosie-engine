// SNES-style music and sound effects as a stream of 32 kHz samples: SnesSong data played by
// SnesSequencer on a SnesDsp. A host plays it (PcmStreamSink in @rosie-engine/web takes
// any object of this shape); tests and tools can render it directly.
//
// Music is a pure function of (track, frame): after seekMusic(track, frame) the music
// voices are exactly those that playing the track from frame 0 gives at that frame. A
// sound effect that is playing goes on across a seek: its voices are carried over. That is
// how restore, rewind and rollback (AudioSync restarts the music at the new position) stay
// in step with the picture without cutting effects.
//
// Cost. A seek starts from the nearest checkpoint (a copy of the DSP every
// `checkpointFrames` frames, default 300, kept per track in host memory, never in game
// state) and plays forward without output, about 40 us a frame. Checkpoints are saved on
// the way, and while the music plays as long as no sound effect has touched the DSP since
// the last seek (an effect's voices would make them impure). So a seek to a position
// already heard costs at most `checkpointFrames` frames; to reach far ahead quickly, call
// prepare(track, frames) in slices beforehand (at load, or a slice per idle frame).
// `seekFrames` says how many frames the last seek played.
import type { PcmSource } from '@rosie-engine/core';
import { SnesDsp, dspSamplesForFrame, SNES_DSP_RATE } from './SnesDsp.js';
import { SnesSequencer } from './SnesSequencer.js';
import { SnesSong, SnesSongNote, snesAramLayout, songFrame } from './SnesSong.js';
import type { SnesVoiceState } from './SnesDspVoice.js';

type SnesDspSourceOptions = {
  songs: Readonly<Record<string, SnesSong>>;
  sfx?: Readonly<Record<string, SnesSong>>;
  // Video frame rate as frames per `fpsScale` seconds (default NTSC, 600988 / 10000).
  fps?: number;
  fpsScale?: number;
  checkpointFrames?: number;
};

type Checkpoint = { dsp: SnesDsp; notes: (SnesSongNote | null)[] };
// The voices of a playing sound effect, carried across a music seek.
type SfxVoices = { i: number; state: SnesVoiceState; note: SnesSongNote | null }[];

// Voices (bit i = voice i) a song's notes use.
const voicesOf = (song: SnesSong) => song.notes.reduce((m, n) => m | (1 << n.voice), 0);

// Implements core's PcmSource, so web's PcmStreamSink plays it.
class SnesDspSource implements PcmSource {
  readonly sampleRate = SNES_DSP_RATE;
  private dsp = new SnesDsp();
  private seq: SnesSequencer | null = null;
  private track: string | null = null;
  private song: SnesSong | null = null;
  // Music position of the next frame, and samples left in the current one.
  private frame = 0;
  private left = 0;
  private sfx: { song: SnesSong; frame: number } | null = null;
  private owned = 0;
  // No sound effect has touched the DSP since the last seek: checkpoints may be saved.
  private clean = false;
  private readonly checkpoints = new Map<string, Map<number, Checkpoint>>();
  private readonly scratch = [new Int16Array(1024), new Int16Array(1024)];
  private readonly step: number;
  private seekCost = 0;

  constructor(private readonly o: SnesDspSourceOptions) {
    for (const [id, s] of Object.entries({ ...o.songs, ...(o.sfx ?? {}) }))
      if (!Number.isInteger(s.length) || s.length < 1) throw new RangeError(`song ${id}: length`);
    this.step = o.checkpointFrames ?? 300;
    if (!Number.isInteger(this.step) || this.step < 1)
      throw new RangeError(`checkpointFrames ${this.step}`);
  }

  // Frames the last seekMusic played without output (its cost).
  get seekFrames(): number {
    return this.seekCost;
  }

  // Starts `track` at music position `frame` (null: music stops; its voices release).
  seekMusic(track: string | null, frame: number): void {
    if (track === null) {
      if (this.song && this.seq) this.seq.stop(this.song, this.sfx ? this.owned : 0);
      this.song = this.track = null;
      return;
    }
    const song = this.songOf(track);
    if (!Number.isInteger(frame) || frame < 0) throw new RangeError(`music frame ${frame}`);
    const sfx = this.sfx,
      voices = this.sfxVoices();
    this.sfx = null;
    this.track = track;
    this.song = song;
    this.seekCost = this.advance(song, this.saved(track), frame, Infinity);
    this.frame = frame;
    this.left = 0;
    this.clean = !sfx;
    if (sfx) {
      this.sfx = sfx;
      this.putSfxVoices(voices!);
    }
  }

  // Builds `track`'s checkpoints up to music frame `frames`, playing at most `budget`
  // frames (default 600) without changing what is playing. Returns true when done; call
  // again (e.g. once per idle frame) until it is.
  prepare(track: string, frames: number, budget = 600): boolean {
    const song = this.songOf(track),
      saved = this.saved(track);
    const target = Math.floor(Math.max(0, frames) / this.step) * this.step;
    if (saved.has(target)) return true;
    const keep = [
      this.dsp,
      this.seq,
      this.track,
      this.song,
      this.frame,
      this.left,
      this.sfx,
    ] as const;
    const clean = this.clean;
    this.sfx = null;
    this.song = song;
    this.advance(song, saved, target, Math.max(1, budget));
    [this.dsp, this.seq, this.track, this.song, this.frame, this.left, this.sfx] = keep;
    this.clean = clean;
    return saved.has(target);
  }

  // Plays sound effect `id` with `framesLeft` frames to go (null: stops the effect).
  startSfx(id: string | null, framesLeft: number): void {
    if (this.sfx && this.seq) this.seq.stop(this.sfx.song);
    this.sfx = null;
    if (id === null) return;
    const song = this.o.sfx?.[id];
    if (!song) throw new RangeError(`no sound effect ${id}`);
    if (!this.seq) this.fresh(null);
    this.sfx = { song, frame: Math.max(0, song.length - Math.max(0, Math.trunc(framesLeft))) };
    this.clean = false;
  }

  // Voices a sound effect owns this frame (bit i = voice i): music leaves them alone.
  setMutedChannels(mask: number): void {
    this.owned = mask & 0xff;
  }

  // The next `count` stereo samples.
  render(left: Int16Array, right: Int16Array, count: number): void {
    let at = 0;
    while (at < count) {
      if (this.left === 0) this.stepFrame(false);
      const n = Math.min(count - at, this.left);
      this.dsp.render(left, right, n, at);
      this.left -= n;
      at += n;
    }
  }

  private songOf(track: string): SnesSong {
    const song = this.o.songs[track];
    if (!song) throw new RangeError(`no song ${track}`);
    return song;
  }

  private saved(track: string): Map<number, Checkpoint> {
    let m = this.checkpoints.get(track);
    if (!m) this.checkpoints.set(track, (m = new Map()));
    return m;
  }

  // Sets the DSP to `song` at the last checkpoint at or before `frame` and plays on
  // silently towards `frame`, at most `budget` frames, saving checkpoints. Returns the
  // frames played.
  private advance(
    song: SnesSong,
    saved: Map<number, Checkpoint>,
    frame: number,
    budget: number,
  ): number {
    let from = Math.floor(frame / this.step) * this.step;
    while (from > 0 && !saved.has(from)) from -= this.step;
    const cp = saved.get(from);
    if (cp) this.useCheckpoint(song, cp);
    else this.fresh(song);
    const end = Math.min(frame, from + budget);
    for (let f = from; f < end; f++) {
      if (f % this.step === 0 && !saved.has(f)) saved.set(f, this.checkpoint());
      this.frame = f;
      this.stepFrame(true);
    }
    if (end % this.step === 0 && !saved.has(end)) saved.set(end, this.checkpoint());
    return end - from;
  }

  // Applies the next frame's notes; `silent` renders the frame into scratch at once.
  private stepFrame(silent: boolean): void {
    const f = this.frame;
    if (this.song && this.seq) this.musicFrame(this.song, f, silent);
    if (this.sfx && this.seq && !silent) {
      this.seq.frame(this.sfx.song, this.sfx.frame, 0, this.sfx.frame === 0);
      if (++this.sfx.frame > this.sfx.song.length) this.sfx = null;
    }
    this.left = dspSamplesForFrame(f, this.o.fps, this.o.fpsScale);
    this.frame = f + 1;
    if (silent) {
      for (let n = this.left; n > 0; n -= 1024)
        this.dsp.render(this.scratch[0]!, this.scratch[1]!, Math.min(1024, n));
      this.left = 0;
    }
  }

  // Music frame f: a checkpoint while playing clean, then the frame's notes. Past the end
  // of a song without a loop, everything still sounding is keyed off once.
  private musicFrame(song: SnesSong, f: number, silent: boolean): void {
    if (!silent && this.clean && f % this.step === 0) {
      const saved = this.saved(this.track!);
      if (!saved.has(f)) saved.set(f, this.checkpoint());
    }
    const sf = songFrame(song, f),
      skip = this.sfx ? this.owned : 0;
    if (sf >= 0) this.seq!.frame(song, sf, skip, f > 0 && sf === song.loopStart && sf !== f);
    else if (f === song.length) this.seq!.stop(song, skip);
  }

  // The voices of the playing sound effect (null when none).
  private sfxVoices(): SfxVoices | null {
    if (!this.sfx || !this.seq) return null;
    const mask = voicesOf(this.sfx.song),
      out: SfxVoices = [];
    for (let i = 0; i < 8; i++)
      if (mask & (1 << i))
        out.push({ i, state: this.dsp.voices[i]!.snapshot(), note: this.seq.notes[i] ?? null });
    return out;
  }

  private putSfxVoices(voices: SfxVoices): void {
    const notes = [...this.seq!.notes];
    for (const v of voices) {
      this.dsp.voices[v.i]!.restore(v.state);
      notes[v.i] = v.note;
    }
    this.seq!.setNotes(notes);
  }

  // A new DSP with `song`'s instruments and every sound effect's loaded.
  private fresh(song: SnesSong | null): void {
    const all = [...(song ? [song] : []), ...Object.values(this.o.sfx ?? {})];
    const instruments = new Map(all.flatMap((s) => Object.entries(s.instruments)));
    const layout = snesAramLayout(all, song?.echo?.delay ?? 0);
    this.dsp = new SnesDsp();
    this.seq = new SnesSequencer(this.dsp, layout, instruments);
    this.seq.load();
    if (song) this.seq.setUp(song);
  }

  private checkpoint(): Checkpoint {
    const dsp = new SnesDsp();
    dsp.restore(this.dsp.snapshot());
    return { dsp, notes: [...this.seq!.notes] };
  }

  private useCheckpoint(song: SnesSong, cp: Checkpoint): void {
    this.fresh(song);
    this.dsp.restore(cp.dsp.snapshot());
    this.seq!.setNotes(cp.notes);
  }
}

// Renders `frames` video frames of `song` from frame 0 (a test or tool helper).
function renderSnesSong(
  song: SnesSong,
  frames: number,
  o: Omit<SnesDspSourceOptions, 'songs'> = {},
): { left: Int16Array; right: Int16Array } {
  const src = new SnesDspSource({ ...o, songs: { song } });
  src.seekMusic('song', 0);
  let n = 0;
  for (let f = 0; f < frames; f++) n += dspSamplesForFrame(f, o.fps, o.fpsScale);
  const left = new Int16Array(n),
    right = new Int16Array(n);
  src.render(left, right, n);
  return { left, right };
}

export { SnesDspSourceOptions, SnesDspSource, renderSnesSong };
