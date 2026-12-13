// An AudioSink that streams a PcmSource (a console's DSP or synth model, see core's
// Output.ts) through Web Audio: the source renders short chunks of stereo PCM, each played
// by its own AudioBufferSourceNode, back to back on the context's clock.
//
// AudioSync drives it with seconds; the sink turns them back into video frames
// (offset * fps, rounded: AudioSync's offsets are frame / fps, so this is exact when both
// use the same fps, which is why `fps` is required) and calls the source.
//
// Timing. The sink keeps the music position it was last given and the time it was given
// (on `now`, a wall clock). From these it knows where the music should be, and it re-seeks
// the source when the sound drifts from that by more than a chunk: after a late unlock()
// (the source does not advance before it), when the audio clock runs at another rate than
// the wall clock, and so on. While the page is hidden that clock stops, as the game loop
// does. A seek never throws away rendered chunks: the chunks already queued (at most two)
// play out, and the source is seeked to where the music will be when its next chunk
// starts. So a sound effect playing across a seek or a restore loses nothing.
//
// Before unlock() (or with no Web Audio) the source still gets every call but renders
// nothing.
import { AudioSink, PcmSource } from '@rosie-engine/core';
import { PageVisibility } from './ChipAudioSink.js';

type PcmStreamOptions = {
  // Video frames per second of the game, the same value AudioSync is given.
  fps: number;
  volume?: number;
  // Length of one chunk (default 0.05 s); two chunks are kept scheduled ahead.
  chunkSeconds?: number;
  // As ChipAudioSink: suspend while the page is hidden (default true), the page to watch.
  pauseWhenHidden?: boolean;
  page?: PageVisibility;
  // Injection points (tests, or a shared context). `now` is a wall clock in seconds
  // (default performance.now() / 1000).
  createContext?: () => AudioContext | null;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (id: unknown) => void;
  now?: () => number;
};

// A page that can also forget a listener (a real document can).
type Page = PageVisibility & {
  removeEventListener?(type: 'visibilitychange', fn: () => void): void;
};

// Delay before the first chunk after unlock (seconds).
const START_DELAY = 0.01;

function defaultContext(): AudioContext | null {
  const g = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AC = g.AudioContext ?? g.webkitAudioContext;
  return AC ? new AC() : null;
}

class PcmStreamSink implements AudioSink {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private timer: unknown = null;
  private nextTime = 0;
  private readonly nodes = new Set<AudioBufferSourceNode>();
  private vol: number;
  private readonly fps: number;
  private readonly chunk: number;
  private readonly left: Int16Array;
  private readonly right: Int16Array;
  private readonly now: () => number;
  // The music the game plays: track, and its frame at wall time `anchorAt`.
  private track: string | null = null;
  private anchorFrame = 0;
  private anchorAt = 0;
  private hiddenAt: number | null = null;
  // The source's music: frame `seekFrame` starts at context time `seekTime`.
  private seekFrame = 0;
  private seekTime = 0;
  // The last sound effect: id, frames left, wall time it was given.
  private sfx: { id: string; left: number; at: number } | null = null;
  private pageListener: { page: Page; fn: () => void } | null = null;

  constructor(
    private readonly source: PcmSource,
    private readonly o: PcmStreamOptions,
  ) {
    this.fps = o?.fps;
    if (!(this.fps > 0)) throw new RangeError(`fps ${this.fps}`);
    const seconds = o.chunkSeconds ?? 0.05;
    if (!(seconds >= 0.005 && seconds <= 1)) throw new RangeError('chunkSeconds: 0.005..1');
    if (!(source.sampleRate > 0)) throw new RangeError(`sample rate ${source.sampleRate}`);
    this.vol = o.volume ?? 0.5;
    if (!(this.vol >= 0 && this.vol <= 1)) throw new RangeError(`volume ${this.vol}`);
    this.chunk = Math.max(1, Math.round(seconds * source.sampleRate));
    this.left = new Int16Array(this.chunk);
    this.right = new Int16Array(this.chunk);
    this.now = o.now ?? (() => globalThis.performance.now() / 1000);
  }

  get context() {
    return this.ctx;
  }

  // Master volume (0..1); takes effect at once.
  get volume(): number {
    return this.vol;
  }
  set volume(v: number) {
    if (!(v >= 0 && v <= 1)) throw new RangeError(`volume ${v}`);
    this.vol = v;
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  // Creates (once) and resumes the context, and starts streaming from where the music is
  // now. Call from a user gesture.
  unlock(): void {
    if (!this.ctx) {
      const ctx = (this.o.createContext ?? defaultContext)();
      if (!ctx) return;
      this.ctx = ctx;
      this.out = ctx.createGain();
      this.out.gain.value = this.vol;
      this.out.connect(ctx.destination);
      this.nextTime = ctx.currentTime + START_DELAY;
      this.dropStaleSfx();
      if (this.track !== null) this.seekSource();
      this.watchPage(ctx);
      const ms = Math.max(1, Math.floor((this.chunk / this.source.sampleRate) * 500));
      this.timer = (this.o.setInterval ?? ((f, t) => globalThis.setInterval(f, t)))(
        () => this.pump(),
        ms,
      );
      this.pump();
    }
    const resumed: unknown = this.ctx.resume?.();
    if (resumed instanceof Promise) resumed.catch(() => {});
  }

  // Stops streaming, forgets the page and closes the context; unlock() opens a new one.
  close(): void {
    if (this.timer !== null)
      (
        this.o.clearInterval ??
        ((id) => globalThis.clearInterval(id as ReturnType<typeof setInterval>))
      )(this.timer);
    this.timer = null;
    for (const n of this.nodes) n.stop();
    this.nodes.clear();
    const l = this.pageListener;
    l?.page.removeEventListener?.('visibilitychange', l.fn);
    this.pageListener = null;
    this.hiddenAt = null;
    const closed: unknown = this.ctx?.close?.();
    if (closed instanceof Promise) closed.catch(() => {});
    this.ctx = null;
    this.out = null;
  }

  startMusic(track: string, offsetSeconds: number): void {
    this.track = track;
    this.anchorFrame = Math.max(0, Math.round(offsetSeconds * this.fps));
    this.anchorAt = this.clock();
    if (this.ctx) this.seekSource();
    else this.source.seekMusic(track, this.anchorFrame);
  }
  // Silences the music from the next chunk on; renders nothing, so a startMusic right
  // after it (a restore) costs one seek.
  stopMusic(): void {
    this.track = null;
    this.source.seekMusic(null, 0);
  }
  playSfx(id: string, remainingSeconds: number): void {
    const left = Math.max(0, Math.round(remainingSeconds * this.fps));
    this.sfx = { id, left, at: this.clock() };
    this.source.startSfx(id, left);
  }
  stopSfx(): void {
    this.sfx = null;
    this.source.startSfx(null, 0);
  }
  setMutedChannels(mask: number): void {
    this.source.setMutedChannels(mask);
  }

  // The wall clock, stopped while the page is hidden.
  private clock(): number {
    return this.hiddenAt ?? this.now();
  }

  // The frame the music should be at at context time `t` (from the wall clock now).
  private expectedFrame(t: number): number {
    const ctx = this.ctx!;
    return this.anchorFrame + (this.clock() - this.anchorAt + (t - ctx.currentTime)) * this.fps;
  }

  // Seeks the source to where the music will be when its next chunk starts.
  private seekSource(): void {
    const ctx = this.ctx!;
    if (this.nextTime < ctx.currentTime) this.nextTime = ctx.currentTime + START_DELAY;
    this.seekTime = this.nextTime;
    this.seekFrame = Math.max(0, Math.round(this.expectedFrame(this.nextTime)));
    this.source.seekMusic(this.track, this.seekFrame);
  }

  // An effect that would have ended before unlock is not started late.
  private dropStaleSfx(): void {
    const s = this.sfx;
    if (s && s.left - (this.clock() - s.at) * this.fps <= 0) this.stopSfx();
  }

  // Re-seeks when the music has drifted more than a chunk; then schedules chunks until two
  // are queued ahead of the context's clock.
  private pump(): void {
    const ctx = this.ctx,
      out = this.out;
    if (!ctx || !out || this.hiddenAt !== null) return;
    const rate = this.source.sampleRate,
      seconds = this.chunk / rate;
    if (this.nextTime < ctx.currentTime) this.nextTime = ctx.currentTime + START_DELAY;
    if (this.track !== null) {
      const t = this.nextTime;
      const playing = this.seekFrame + (t - this.seekTime) * this.fps;
      if (Math.abs(playing - this.expectedFrame(t)) > seconds * this.fps + 1) this.seekSource();
    }
    while (this.nextTime < ctx.currentTime + seconds * 2) this.queueChunk(ctx, out, rate);
  }

  private queueChunk(ctx: AudioContext, out: GainNode, rate: number): void {
    this.source.render(this.left, this.right, this.chunk);
    const buf = ctx.createBuffer(2, this.chunk, rate);
    const l = buf.getChannelData(0),
      r = buf.getChannelData(1);
    for (let i = 0; i < this.chunk; i++) {
      l[i] = this.left[i]! / 32768;
      r[i] = this.right[i]! / 32768;
    }
    const node = ctx.createBufferSource();
    node.buffer = buf;
    node.connect(out);
    node.onended = () => this.nodes.delete(node);
    node.start(this.nextTime);
    this.nodes.add(node);
    this.nextTime += this.chunk / rate;
  }

  // Suspends the context while the page is hidden and stops the music clock with it.
  private watchPage(ctx: AudioContext): void {
    if (!(this.o.pauseWhenHidden ?? true)) return;
    const page =
      (this.o.page as Page | undefined) ??
      ((globalThis as { document?: unknown }).document as Page | undefined);
    if (!page) return;
    const fn = () => {
      if (this.ctx !== ctx) return;
      if (page.hidden && this.hiddenAt === null) this.hiddenAt = this.now();
      else if (!page.hidden && this.hiddenAt !== null) {
        const away = this.now() - this.hiddenAt;
        this.anchorAt += away;
        if (this.sfx) this.sfx.at += away;
        this.hiddenAt = null;
      }
      const done: unknown = page.hidden ? ctx.suspend?.() : ctx.resume?.();
      if (done instanceof Promise) done.catch(() => {});
    };
    page.addEventListener('visibilitychange', fn);
    this.pageListener = { page, fn };
  }
}

export { PcmStreamOptions, PcmStreamSink };
