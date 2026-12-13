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
    timers = [];
  const sink = new PcmStreamSink(src, {
    fps: 50,
    chunkSeconds: 0.02,
    createContext: () => ctx,
    setInterval: (fn, ms) => (timers.push({ fn, ms, live: true }), timers.length - 1),
    clearInterval: (id) => (timers[id].live = false),
    ...o,
  });
  return { src, ctx, timers, sink };
}

// ---- streaming ----
{
  const { src, ctx, timers, sink } = make();
  // Before unlock: the source gets the calls, nothing is rendered.
  sink.startMusic('song', 1);
  eq(src.calls, [['seek', 'song', 50]], '1 s at 50 fps is frame 50');
  eq(sink.context, null);
  sink.unlock();
  eq(timers.length, 1);
  eq(timers[0].ms, 10, 'the timer runs every half chunk');
  // Two chunks of 20 samples queued from 5.01 s.
  eq(
    ctx.started.map((n) => +n.at.toFixed(3)),
    [5.01, 5.03],
  );
  const b = ctx.started[0].buffer;
  eq([b.length, b.rate], [20, 1000]);
  eq(b.getChannelData(0)[0], 50 / 32768, 'left: music frame');
  eq(b.getChannelData(1)[0], -0.5, 'right: -16384 / 32768');
  eq(ctx.started[1].buffer.getChannelData(1)[0], (20 - 16384) / 32768, 'chunks follow on');
  // As time passes the timer keeps two chunks ahead.
  ctx.currentTime = 5.035;
  timers[0].fn();
  eq(
    ctx.started.map((n) => +n.at.toFixed(3)),
    [5.01, 5.03, 5.05, 5.07],
  );
  // A seek drops the queued chunks and continues at once.
  src.calls.length = 0;
  sink.startMusic('song', 2.5);
  eq(src.calls[0], ['seek', 'song', 125]);
  ok(
    ctx.started.slice(0, 4).every((n) => n.stopped),
    'queued chunks stopped',
  );
  eq(+ctx.started[4].at.toFixed(3), 5.045, 'the new position starts now');
  eq(ctx.started[4].buffer.getChannelData(0)[0], 125 / 32768);
  sink.stopMusic();
  eq(src.calls.filter((c) => c[0] === 'seek').at(-1), ['seek', null, 0]);
  // Sound effects and muting go straight to the source; no chunks dropped.
  const before = ctx.started.length;
  sink.playSfx('blip', 0.1);
  sink.stopSfx();
  sink.setMutedChannels(5);
  eq(src.calls.slice(-3), [
    ['sfx', 'blip', 5],
    ['sfx', null, 0],
    ['mute', 5],
  ]);
  eq(ctx.started.length, before);
  // A late timer (a hidden tab) restarts from now rather than in the past.
  ctx.currentTime = 9;
  timers[0].fn();
  ok(ctx.started.at(-2).at >= 9, 'no chunk scheduled in the past');
  // Volume.
  eq(sink.volume, 0.5);
  sink.volume = 0.25;
  eq([sink.volume, ctx.target], [0.25, 0.25]);
  throws(() => (sink.volume = 2), /volume 2/);
  // Close: timer cleared, chunks stopped, context closed; unlock opens a new one.
  sink.close();
  eq([timers[0].live, ctx.closed, sink.context], [false, true, null]);
  ok(ctx.started.every((n) => n.stopped));
  sink.unlock();
  eq(timers.length, 2);
  sink.close();
}

// ---- page visibility, no Web Audio, options ----
{
  const listeners = [];
  const page = { hidden: false, addEventListener: (t, fn) => listeners.push(fn) };
  const { ctx, sink } = make({ page });
  sink.unlock();
  page.hidden = true;
  listeners[0]();
  eq(ctx.state, 'suspended');
  page.hidden = false;
  listeners[0]();
  eq(ctx.state, 'running');
  const quiet = make({
    page: { hidden: false, addEventListener: () => assert.fail() },
    pauseWhenHidden: false,
  });
  quiet.sink.unlock();
  const none = make({ createContext: () => null });
  none.sink.unlock();
  none.sink.startMusic('song', 0);
  eq([none.sink.context, none.timers.length], [null, 0], 'no Web Audio: silent');
  throws(() => make({ fps: 0 }), /fps 0/);
  throws(() => make({ chunkSeconds: 5 }), /chunkSeconds/);
  throws(() => new PcmStreamSink({ ...new FakeSource(), sampleRate: 0 }), /sample rate 0/);
}

// ---- through AudioSync: restore and rollback restart at the right frame ----
{
  const { src, sink } = make();
  sink.unlock();
  const sync = new AudioSync(sink, 50);
  const state = (frame, position, sfx = null) => ({
    frame,
    music: { track: 'song', position, playing: true },
    sfx,
    mutedChannels: sfx ? 1 : 0,
  });
  src.calls.length = 0;
  sync.apply(state(10, 0));
  for (let f = 11; f < 20; f++) sync.apply(state(f, f - 10));
  eq(
    src.calls.filter((c) => c[0] === 'seek'),
    [['seek', 'song', 0]],
    'continuous play: one start',
  );
  sync.apply(state(5, 333)); // a restore
  eq(src.calls.filter((c) => c[0] === 'seek').slice(-2), [
    ['seek', null, 0],
    ['seek', 'song', 333],
  ]);
  sync.apply(state(6, 334, { id: 'hit', end: 30 }));
  eq(src.calls.filter((c) => c[0] !== 'render').slice(-2), [
    ['sfx', 'hit', 24],
    ['mute', 1],
  ]);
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
  const bare = { width: 0, height: 0 };
  fitCanvas(bare, out(256, 448, 2));
  eq([bare.width, bare.height], [256, 448], 'a canvas without style');
  eq(displaySize(out(256, 448, 2)), { width: 512, height: 448 });
  eq(displaySize(out(320, 240)), { width: 320, height: 240 });
}

console.log(`PASS web pcm stream (${checks} checks)`);
