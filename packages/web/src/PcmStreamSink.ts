// An AudioSink that streams a PcmSource (a console's DSP or synth model, see core's
// Output.ts) through Web Audio: the source renders short chunks of stereo PCM, each played
// by its own AudioBufferSourceNode, back to back on the context's clock.
//
// AudioSync drives it with seconds; the sink turns them back into video frames
// (offset * fps, rounded: AudioSync's offsets are frame / fps, so this is exact) and calls
// the source. startMusic and stopMusic drop the chunks not played yet and continue from
// the new position at once; sound effects start with the next chunk (at most about two
// chunks later). Before unlock() (or with no Web Audio) the source still gets every call,
// so its state stays right, but nothing is rendered.
import { AudioSink, PcmSource } from '@rosie-engine/core';
import { PageVisibility } from './ChipAudioSink.js';

type PcmStreamOptions = {
  // Video frames per second, for seconds -> frames (default NTSC, 60.0988).
  fps?: number;
  volume?: number;
  // Length of one chunk (default 0.05 s); two chunks are kept scheduled ahead.
  chunkSeconds?: number;
  // As ChipAudioSink: suspend while the page is hidden (default true), the page to watch.
  pauseWhenHidden?: boolean;
  page?: PageVisibility;
  // Injection points (tests, or a shared context).
  createContext?: () => AudioContext | null;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (id: unknown) => void;
};

const NTSC_FPS = 600988 / 10000;
// Delay before the first chunk after a start or a seek (seconds).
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

  constructor(
    private readonly source: PcmSource,
    private readonly o: PcmStreamOptions = {},
  ) {
    this.fps = o.fps ?? NTSC_FPS;
    if (!(this.fps > 0)) throw new RangeError(`fps ${this.fps}`);
    const seconds = o.chunkSeconds ?? 0.05;
    if (!(seconds >= 0.005 && seconds <= 1)) throw new RangeError('chunkSeconds: 0.005..1');
    if (!(source.sampleRate > 0)) throw new RangeError(`sample rate ${source.sampleRate}`);
    this.chunk = Math.max(1, Math.round(seconds * source.sampleRate));
    this.left = new Int16Array(this.chunk);
    this.right = new Int16Array(this.chunk);
    this.vol = o.volume ?? 0.5;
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

  // Creates (once) and resumes the context, and starts streaming. Call from a user gesture.
  unlock(): void {
    if (!this.ctx) {
      const ctx = (this.o.createContext ?? defaultContext)();
      if (!ctx) return;
      this.ctx = ctx;
      this.out = ctx.createGain();
      this.out.gain.value = this.vol;
      this.out.connect(ctx.destination);
      this.nextTime = ctx.currentTime + START_DELAY;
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

  // Stops streaming and closes the context; the sink can be unlocked again.
  close(): void {
    if (this.timer !== null)
      (
        this.o.clearInterval ??
        ((id) => globalThis.clearInterval(id as ReturnType<typeof setInterval>))
      )(this.timer);
    this.timer = null;
    this.flush();
    const closed: unknown = this.ctx?.close?.();
    if (closed instanceof Promise) closed.catch(() => {});
    this.ctx = null;
    this.out = null;
  }

  startMusic(track: string, offsetSeconds: number): void {
    this.source.seekMusic(track, Math.max(0, Math.round(offsetSeconds * this.fps)));
    this.restart();
  }
  stopMusic(): void {
    this.source.seekMusic(null, 0);
    this.restart();
  }
  playSfx(id: string, remainingSeconds: number): void {
    this.source.startSfx(id, Math.max(0, Math.round(remainingSeconds * this.fps)));
  }
  stopSfx(): void {
    this.source.startSfx(null, 0);
  }
  setMutedChannels(mask: number): void {
    this.source.setMutedChannels(mask);
  }

  // Schedules chunks until two are queued ahead of the context's clock.
  private pump(): void {
    const ctx = this.ctx,
      out = this.out;
    if (!ctx || !out) return;
    const rate = this.source.sampleRate,
      seconds = this.chunk / rate;
    if (this.nextTime < ctx.currentTime) this.nextTime = ctx.currentTime + START_DELAY;
    while (this.nextTime < ctx.currentTime + seconds * 2) {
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
      this.nextTime += seconds;
    }
  }

  // Drops the queued chunks and streams from the source's new position.
  private restart(): void {
    if (!this.ctx) return;
    this.flush();
    this.nextTime = this.ctx.currentTime + START_DELAY;
    this.pump();
  }

  private flush(): void {
    for (const n of this.nodes) n.stop();
    this.nodes.clear();
  }

  private watchPage(ctx: AudioContext): void {
    if (!(this.o.pauseWhenHidden ?? true)) return;
    const page =
      this.o.page ??
      ((globalThis as { document?: unknown }).document as PageVisibility | undefined);
    page?.addEventListener('visibilitychange', () => {
      if (this.ctx !== ctx) return;
      const done: unknown = page.hidden ? ctx.suspend?.() : ctx.resume?.();
      if (done instanceof Promise) done.catch(() => {});
    });
  }
}

export { PcmStreamOptions, PcmStreamSink };
