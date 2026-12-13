// SNES-style music and sound effects as a stream of 32 kHz samples: SnesSong data played by
// SnesSequencer on a SnesDsp. A host plays it (PcmStreamSink in @rosie-engine/web takes
// any object of this shape); tests and tools can render it directly.
//
// Music is a pure function of (track, frame): after seekMusic(track, frame) the samples are
// exactly those that playing the track from frame 0 gives from that frame on. A seek
// starts from the nearest checkpoint (a copy of the DSP every `checkpointFrames` frames,
// kept per track in host memory, never in game state) and plays forward without output.
// That is how restore, rewind and rollback (AudioSync restarts the music at the new
// position) stay in step with the picture.
import type { PcmSource } from '@rosie-engine/core';
import { SnesDsp, dspSamplesForFrame, SNES_DSP_RATE } from './SnesDsp.js';
import { SnesSequencer } from './SnesSequencer.js';
import { SnesSong, SnesSongNote, snesAramLayout, songFrame } from './SnesSong.js';

type SnesDspSourceOptions = {
  songs: Readonly<Record<string, SnesSong>>;
  sfx?: Readonly<Record<string, SnesSong>>;
  // Video frame rate as frames per `fpsScale` seconds (default NTSC, 600988 / 10000).
  fps?: number;
  fpsScale?: number;
  checkpointFrames?: number;
};

type Checkpoint = { dsp: SnesDsp; notes: (SnesSongNote | null)[] };

// Implements core's PcmSource, so web's PcmStreamSink plays it.
class SnesDspSource implements PcmSource {
  readonly sampleRate = SNES_DSP_RATE;
  private dsp = new SnesDsp();
  private seq: SnesSequencer | null = null;
  private song: SnesSong | null = null;
  // Music position of the next frame, and samples left in the current one.
  private frame = 0;
  private left = 0;
  private sfx: { song: SnesSong; frame: number } | null = null;
  private owned = 0;
  private readonly checkpoints = new Map<string, Map<number, Checkpoint>>();
  private readonly scratch = [new Int16Array(1024), new Int16Array(1024)];

  constructor(private readonly o: SnesDspSourceOptions) {
    for (const [id, s] of Object.entries({ ...o.songs, ...(o.sfx ?? {}) }))
      if (!Number.isInteger(s.length) || s.length < 1) throw new RangeError(`song ${id}: length`);
  }

  // Starts `track` at music position `frame` (null: music stops; its voices release).
  seekMusic(track: string | null, frame: number): void {
    if (track === null) {
      if (this.song && this.seq) this.seq.stop(this.song, this.owned);
      this.song = null;
      return;
    }
    const song = this.o.songs[track];
    if (!song) throw new RangeError(`no song ${track}`);
    if (!Number.isInteger(frame) || frame < 0) throw new RangeError(`music frame ${frame}`);
    const step = this.o.checkpointFrames ?? 300;
    const saved = this.checkpoints.get(track) ?? new Map<number, Checkpoint>();
    this.checkpoints.set(track, saved);
    let from = Math.floor(frame / step) * step;
    while (from > 0 && !saved.has(from)) from -= step;
    this.song = song;
    this.sfx = null;
    const cp = saved.get(from);
    if (cp) this.useCheckpoint(cp);
    else this.fresh(song);
    // Play forward, silently, to `frame`, saving checkpoints on the way.
    for (let f = from; f < frame; f++) {
      if (f % step === 0 && !saved.has(f)) saved.set(f, this.checkpoint());
      this.frame = f;
      this.stepFrame(true);
    }
    if (frame % step === 0 && !saved.has(frame)) saved.set(frame, this.checkpoint());
    this.frame = frame;
    this.left = 0;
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

  // Applies the next frame's notes; `silent` renders the frame into scratch at once.
  private stepFrame(silent: boolean): void {
    const f = this.frame;
    if (this.song && this.seq) {
      const sf = songFrame(this.song, f);
      const looped = f > 0 && sf === this.song.loopStart && sf !== f;
      this.seq.frame(this.song, sf, this.sfx ? this.owned : 0, looped);
    }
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

  private useCheckpoint(cp: Checkpoint): void {
    this.fresh(this.song);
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
