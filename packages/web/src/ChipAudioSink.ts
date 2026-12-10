// An AudioSink on Web Audio with simple chip voices (square, triangle, sawtooth, sine,
// noise). Songs and sound effects are data supplied by the game; this class only schedules
// them. It does not emulate the NES APU: it is a light, dependency-free approximation.
//
// Browsers start audio suspended until a user gesture: call unlock() from one (bindInput's
// onGesture does). Before that, every call is a silent no-op.
import { AudioSink } from '@rosie-engine/core';

type ChipWave = 'square' | 'triangle' | 'sawtooth' | 'sine' | 'noise';
// One note. `at` is seconds after the step (or sfx) start; `to` slides the pitch.
type ChipNote = {
  wave: ChipWave;
  freq?: number;
  to?: number;
  at?: number;
  duration: number;
  volume: number;
};
// A looping song: `steps` steps of `stepSeconds`; notesAt(step) gives that step's notes.
type ChipSong = { stepSeconds: number; steps: number; notesAt(step: number): readonly ChipNote[] };
type ChipSfx = readonly ChipNote[];
type ChipAudioOptions = {
  songs?: Readonly<Record<string, ChipSong>>;
  sfx?: Readonly<Record<string, ChipSfx>>;
  volume?: number;
  // How far ahead notes are scheduled, and how often the scheduler runs (seconds).
  lookahead?: number;
  interval?: number;
  // Suspend the audio context while the page is hidden, as the game loop stops then too
  // (default true). `page` is the document to watch (default globalThis.document).
  pauseWhenHidden?: boolean;
  page?: PageVisibility;
  // Injection points (tests, or a shared context).
  createContext?: () => AudioContext | null;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (id: unknown) => void;
};

type PageVisibility = {
  hidden: boolean;
  addEventListener(type: 'visibilitychange', fn: () => void): void;
};

const midiToHz = (n: number) => 440 * 2 ** ((n - 69) / 12);
// exponentialRamp* rejects 0; this is the floor used for fades.
const SILENT = 0.001;
// How late (seconds) a music step may be and still play; later ones are skipped.
const LATE_TOLERANCE = 0.02;

function defaultContext(): AudioContext | null {
  const g = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AC = g.AudioContext ?? g.webkitAudioContext;
  return AC ? new AC() : null;
}

class ChipAudioSink implements AudioSink {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private song: ChipSong | null = null;
  private songT0 = 0;
  private nextStep = 0;
  private timer: unknown = null;
  private readonly musicNodes = new Set<AudioScheduledSourceNode>();
  private readonly sfxNodes = new Set<AudioScheduledSourceNode>();
  private mutedFlag = false;

  constructor(private readonly o: ChipAudioOptions = {}) {}

  get muted() {
    return this.mutedFlag;
  }
  get context() {
    return this.ctx;
  }

  // Creates (once) and resumes the context. Call from a user gesture.
  unlock(): void {
    if (!this.ctx) {
      const ctx = (this.o.createContext ?? defaultContext)();
      if (!ctx) return;
      this.ctx = ctx;
      this.out = ctx.createGain();
      this.out.gain.value = this.mutedFlag ? 0 : (this.o.volume ?? 0.5);
      this.out.connect(ctx.destination);
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate / 2), ctx.sampleRate);
      const d = buf.getChannelData(0);
      let r = 0x1234;
      for (let i = 0; i < d.length; i++) {
        r = (Math.imul(r, 1103515245) + 12345) & 0x7fffffff;
        d[i] = (r / 0x3fffffff - 1) * 0.6;
      }
      this.noise = buf;
      if (this.o.pauseWhenHidden ?? true) {
        const page =
          this.o.page ??
          ((globalThis as { document?: unknown }).document as PageVisibility | undefined);
        page?.addEventListener('visibilitychange', () => {
          const ctx = this.ctx!;
          const done: unknown = page.hidden ? ctx.suspend?.() : ctx.resume?.();
          if (done instanceof Promise) done.catch(() => {});
        });
      }
    }
    // Some implementations return nothing instead of a Promise.
    const resumed: unknown = this.ctx.resume?.();
    if (resumed instanceof Promise) resumed.catch(() => {});
  }

  setMuted(muted: boolean): void {
    this.mutedFlag = muted;
    if (this.out && this.ctx)
      this.out.gain.setTargetAtTime(muted ? 0 : (this.o.volume ?? 0.5), this.ctx.currentTime, 0.02);
  }

  // Schedules one note at absolute context time t into `list`.
  private play(list: Set<AudioScheduledSourceNode>, n: ChipNote, t: number) {
    const { ctx, out } = this;
    if (!ctx || !out) return;
    const start = t + (n.at ?? 0),
      end = start + n.duration;
    const g = ctx.createGain();
    g.gain.setValueAtTime(n.volume, start);
    g.gain.exponentialRampToValueAtTime(SILENT, end);
    let src: AudioScheduledSourceNode;
    if (n.wave === 'noise') {
      if (!this.noise) return;
      const b = ctx.createBufferSource();
      b.buffer = this.noise;
      src = b;
    } else {
      const osc = ctx.createOscillator();
      osc.type = n.wave;
      const f0 = n.freq ?? 440;
      osc.frequency.setValueAtTime(f0, start);
      if (n.to !== undefined && n.to > 0 && n.to !== f0)
        osc.frequency.exponentialRampToValueAtTime(n.to, end);
      src = osc;
    }
    src.connect(g).connect(out);
    src.start(start);
    src.stop(end + 0.02);
    list.add(src);
    src.onended = () => list.delete(src);
  }

  private schedule = () => {
    const { ctx, song } = this;
    if (!ctx || !song) return;
    const horizon = ctx.currentTime + (this.o.lookahead ?? 0.15);
    while (this.songT0 + this.nextStep * song.stepSeconds < horizon) {
      const due = this.songT0 + this.nextStep * song.stepSeconds;
      // A step that is already past (the timer was throttled or the page stalled) is
      // skipped, not played late: playing every missed step at once sounds like a blast.
      // The song stays on the clock, so it resumes at the right step.
      if (due >= ctx.currentTime - LATE_TOLERANCE)
        for (const n of song.notesAt(this.nextStep % song.steps))
          this.play(this.musicNodes, n, Math.max(ctx.currentTime, due));
      this.nextStep++;
    }
  };

  startMusic(track: string, offsetSeconds: number): void {
    this.stopMusic();
    const song = this.o.songs?.[track];
    if (!this.ctx || !song) return;
    this.song = song;
    this.songT0 = this.ctx.currentTime - offsetSeconds;
    this.nextStep = Math.ceil(offsetSeconds / song.stepSeconds - 1e-9);
    this.schedule();
    this.timer = (this.o.setInterval ?? ((f, ms) => globalThis.setInterval(f, ms)))(
      this.schedule,
      (this.o.interval ?? 0.025) * 1000,
    );
  }
  stopMusic(): void {
    if (this.timer !== null)
      (
        this.o.clearInterval ??
        ((id) => globalThis.clearInterval(id as ReturnType<typeof setInterval>))
      )(this.timer);
    this.timer = null;
    this.song = null;
    for (const n of this.musicNodes) n.stop();
    this.musicNodes.clear();
  }
  playSfx(id: string): void {
    const sfx = this.o.sfx?.[id];
    if (!this.ctx || !sfx) return;
    const t = this.ctx.currentTime;
    for (const n of sfx) this.play(this.sfxNodes, n, t);
  }
  stopSfx(): void {
    for (const n of this.sfxNodes) n.stop();
    this.sfxNodes.clear();
  }
  setMutedChannels(): void {}
}

export {
  PageVisibility,
  ChipWave,
  ChipNote,
  ChipSong,
  ChipSfx,
  ChipAudioOptions,
  ChipAudioSink,
  midiToHz,
};
