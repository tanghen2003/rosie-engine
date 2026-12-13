// Synthetic tests for core's PcmSource contract, web's PcmStreamSink (chunks scheduled
// back to back, seconds turned into frames, seeks that drop queued chunks, volume, close,
// page visibility, no Web Audio) driven directly and through AudioSync, and pixelAspect
// in fitCanvas / displaySize. Web Audio, timers and the page are fakes.
import assert from 'node:assert/strict';
import { AudioSync } from '@rosie-engine/core';
import { PcmStreamSink, fitCanvas, displaySize } from '@rosie-engine/web';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);

// A PcmSource whose samples say where they come from: music frame f's samples hold f on
// the left and the sample index within the source's output on the right.
class FakeSource {
  sampleRate = 1000;
  calls = [];
  frame = 0;
  track = null;
  n = 0;
  seekMusic(track, frame) {
    this.calls.push(['seek', track, frame]);
    this.track = track;
    this.frame = frame;
  }
  startSfx(id, left) {
    this.calls.push(['sfx', id, left]);
  }
  setMutedChannels(mask) {
    this.calls.push(['mute', mask]);
  }
  render(l, r, count) {
    this.calls.push(['render', count]);
    for (let i = 0; i < count; i++) {
      l[i] = this.track ? this.frame : 0;
      r[i] = this.n++ - 16384;
    }
  }
}
class FakeContext {
  currentTime = 5;
  destination = {};
  started = [];
  state = 'running';
  createGain() {
    return { gain: { value: 0, setTargetAtTime: (v) => (this.target = v) }, connect() {} };
  }
  createBuffer(channels, length, rate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { length, rate, getChannelData: (c) => data[c] };
  }
  createBufferSource() {
    const ctx = this;
    return {
      connect() {},
      start(t) {
        this.at = t;
        ctx.started.push(this);
      },
      stop() {
        this.stopped = true;
      },
    };
  }
  resume() {
    this.state = 'running';
    return Promise.resolve();
  }
  suspend() {
    this.state = 'suspended';
    return Promise.resolve();
  }
  close() {
    this.closed = true;
    return Promise.resolve();
  }
}
function make(o = {}) {
  const src = new FakeSource(),
    ctx = new FakeContext(),
    timers = [],
    wall = { t: 0 };
  const sink = new PcmStreamSink(src, {
    fps: 50,
    chunkSeconds: 0.02,
    createContext: () => ctx,
    setInterval: (fn, ms) => (timers.push({ fn, ms, live: true }), timers.length - 1),
    clearInterval: (id) => (timers[id].live = false),
    now: () => wall.t,
    ...o,
  });
  return { src, ctx, timers, wall, sink };
}
const seeks = (src) => src.calls.filter((c) => c[0] === 'seek');
const at = (ctx) => ctx.started.map((n) => +n.at.toFixed(3));

// ---- streaming, unlock drift, clock drift, seeks that keep queued chunks ----
{
  const { src, ctx, timers, wall, sink } = make();
  // Before unlock: the source gets the calls, nothing is rendered.
  sink.startMusic('song', 1);
  eq(src.calls, [['seek', 'song', 50]], '1 s at 50 fps is frame 50');
  eq(sink.context, null);
  // A click 3 s later: the music has moved on, and the source is seeked there (3.01 s
  // after frame 50, as the first chunk starts at 5.01).
  wall.t = 3;
  sink.unlock();
  eq(seeks(src).at(-1), ['seek', 'song', 201], 'unlock seeks to where the music is now');
  eq(timers[0].ms, 10, 'the timer runs every half chunk');
  eq(at(ctx), [5.01, 5.03]);
  const b = ctx.started[0].buffer;
  eq([b.length, b.rate], [20, 1000]);
  eq(b.getChannelData(0)[0], 201 / 32768, 'left: music frame');
  eq(b.getChannelData(1)[0], -0.5, 'right: -16384 / 32768');
  eq(ctx.started[1].buffer.getChannelData(1)[0], (20 - 16384) / 32768, 'chunks follow on');
  // Both clocks advance together: two more chunks, no seek.
  const n = seeks(src).length;
  wall.t += 0.035;
  ctx.currentTime += 0.035;
  timers[0].fn();
  eq(at(ctx), [5.01, 5.03, 5.05, 5.07]);
  eq(seeks(src).length, n, 'no drift, no seek');
  // The audio clock falls 0.5 s behind the wall clock: the next chunk re-seeks.
  wall.t += 1.5;
  ctx.currentTime += 1;
  timers[0].fn();
  eq(seeks(src).at(-1), ['seek', 'song', 277], 'drift corrected');
  eq(at(ctx).slice(-2), [6.045, 6.065]);
  // A seek (a restore) keeps the queued chunks; the source continues from where the music
  // will be when its next chunk (at 6.085) starts: 125 + 0.04 s.
  wall.t += 0.01;
  ctx.currentTime += 0.01;
  src.calls.length = 0;
  const queued = ctx.started.length;
  sink.stopMusic();
  sink.startMusic('song', 2.5);
  eq(src.calls, [
    ['seek', null, 0],
    ['seek', 'song', 127],
  ]);
  ok(!ctx.started.some((x) => x.stopped), 'no chunk thrown away');
  eq(ctx.started.length, queued, 'stop + start render nothing');
  timers[0].fn();
  eq(ctx.started.at(-1).buffer.getChannelData(0)[0], 127 / 32768);
  // Sound effects and muting go straight to the source.
  sink.playSfx('blip', 0.1);
  sink.stopSfx();
  sink.setMutedChannels(5);
  eq(src.calls.slice(-3), [
    ['sfx', 'blip', 5],
    ['sfx', null, 0],
    ['mute', 5],
  ]);
  // A late timer (a throttled tab) restarts from now rather than in the past.
  wall.t += 3;
  ctx.currentTime += 3;
  timers[0].fn();
  ok(ctx.started.at(-2).at >= ctx.currentTime, 'no chunk scheduled in the past');
  // Volume.
  eq(sink.volume, 0.5);
  sink.volume = 0.25;
  eq([sink.volume, ctx.target], [0.25, 0.25]);
  throws(() => (sink.volume = 2), /volume 2/);
  // Close: timer cleared, chunks stopped, context closed; unlock opens a new one.
  sink.close();
  eq([timers[0].live, ctx.closed, sink.context], [false, true, null]);
  ok(ctx.started.every((x) => x.stopped));
  sink.unlock();
  eq(timers.length, 2);
  sink.close();
}

// ---- a stale sound effect is not started at unlock ----
{
  const { src, wall, sink } = make();
  sink.playSfx('short', 0.1);
  wall.t = 1;
  sink.unlock();
  eq(
    src.calls.filter((c) => c[0] === 'sfx'),
    [
      ['sfx', 'short', 5],
      ['sfx', null, 0],
    ],
    'an effect over before the click is stopped',
  );
  const long = make();
  long.sink.playSfx('long', 10);
  long.wall.t = 1;
  long.sink.unlock();
  ok(!long.src.calls.some((c) => c[0] === 'sfx' && c[1] === null), 'a long effect goes on');
}

// ---- page visibility: the music clock stops while hidden; close forgets the page ----
{
  const listeners = new Set();
  const page = {
    hidden: false,
    addEventListener: (t, fn) => listeners.add(fn),
    removeEventListener: (t, fn) => listeners.delete(fn),
  };
  const fire = () => listeners.forEach((fn) => fn());
  const { src, ctx, timers, wall, sink } = make({ page });
  sink.startMusic('song', 0);
  sink.unlock();
  const n = seeks(src).length,
    chunks = ctx.started.length;
  page.hidden = true;
  fire();
  eq(ctx.state, 'suspended');
  wall.t += 10; // the context's clock stands still while suspended
  timers[0].fn();
  eq(ctx.started.length, chunks, 'nothing queued while hidden');
  page.hidden = false;
  fire();
  eq(ctx.state, 'running');
  timers[0].fn();
  eq(seeks(src).length, n, 'ten hidden seconds are not drift');
  eq(listeners.size, 1);
  sink.close();
  eq(listeners.size, 0, 'close removes the listener');
  const quiet = make({
    page: { hidden: false, addEventListener: () => assert.fail() },
    pauseWhenHidden: false,
  });
  quiet.sink.unlock();
}

// ---- no Web Audio, options ----
{
  const none = make({ createContext: () => null });
  none.sink.unlock();
  none.sink.startMusic('song', 0);
  eq([none.sink.context, none.timers.length], [null, 0], 'no Web Audio: silent');
  throws(() => make({ fps: 0 }), /fps 0/);
  throws(() => new PcmStreamSink(new FakeSource(), {}), /fps undefined/, 'fps is required');
  throws(() => make({ chunkSeconds: 5 }), /chunkSeconds/);
  throws(() => make({ volume: 2 }), /volume 2/);
  throws(
    () => new PcmStreamSink({ ...new FakeSource(), sampleRate: 0 }, { fps: 60 }),
    /sample rate 0/,
  );
}

// ---- through AudioSync: one start for continuous play; a restore keeps the effect ----
{
  const { src, ctx, sink } = make();
  sink.unlock();
  ctx.currentTime += 0.01; // chunks queued up to 5.05, 0.04 s = 2 frames ahead
  const sync = new AudioSync(sink, 50);
  const state = (frame, position, sfx = null) => ({
    frame,
    music: { track: 'song', position, playing: true },
    sfx,
    mutedChannels: sfx ? 1 : 0,
  });
  src.calls.length = 0;
  sync.apply(state(10, 0, { id: 'hit', end: 30 }));
  for (let f = 11; f < 20; f++) sync.apply(state(f, f - 10, { id: 'hit', end: 30 }));
  eq(
    src.calls.filter((c) => c[0] !== 'render'),
    [
      ['seek', 'song', 2],
      ['sfx', 'hit', 20],
      ['mute', 1],
    ],
    'continuous play: one start (0 + the 0.04 s queued)',
  );
  src.calls.length = 0;
  sync.apply(state(5, 333, { id: 'hit', end: 30 })); // a restore
  eq(src.calls, [
    ['seek', null, 0],
    ['seek', 'song', 335],
  ]);
  ok(!ctx.started.some((x) => x.stopped), "the effect's chunks all play");
}

// ---- pixelAspect ----
{
  const out = (w, h, pixelAspect) => ({
    width: w,
    height: h,
    pixelAspect,
    render: () => new Uint8ClampedArray(w * h * 4),
  });
  const canvas = { width: 0, height: 0, style: { aspectRatio: '' } };
  fitCanvas(canvas, out(512, 224, 0.5));
  eq([canvas.width, canvas.height, canvas.style.aspectRatio], [512, 224, '256 / 224']);
  const plain = { width: 0, height: 0, style: { aspectRatio: 'keep' } };
  fitCanvas(plain, out(256, 224));
  eq([plain.width, plain.style.aspectRatio], [256, 'keep'], 'square pixels: style untouched');
  fitCanvas(canvas, out(256, 224));
  eq(canvas.style.aspectRatio, '', 'back to square: the ratio is cleared');
  fitCanvas(canvas, out(512, 224, 0.5));
  canvas.style.aspectRatio = '4 / 3';
  fitCanvas(canvas, out(256, 224));
  eq(canvas.style.aspectRatio, '4 / 3', 'a ratio the page set is kept');
  const bare = { width: 0, height: 0 };
  fitCanvas(bare, out(256, 448, 2));
  eq([bare.width, bare.height], [256, 448], 'a canvas without style');
  eq(displaySize(out(256, 448, 2)), { width: 512, height: 448 });
  eq(displaySize(out(320, 240)), { width: 320, height: 240 });
}

console.log(`PASS web pcm stream (${checks} checks)`);
