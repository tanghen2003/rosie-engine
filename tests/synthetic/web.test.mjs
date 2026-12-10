// 0.4.0: @rosie-engine/web, run in Node with fakes for Web Audio, DOM events and canvas.
import assert from 'node:assert/strict';
import { InputMapper } from '@rosie-engine/core';
import { NesConsole } from '@rosie-engine/nes';
import {
  ChipAudioSink,
  midiToHz,
  bindInput,
  STANDARD_GAMEPAD,
  ConsoleCanvas,
  NesCanvas,
  fitCanvas,
  runFrameLoop,
} from '@rosie-engine/web';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);

// ---- fake Web Audio ----
class Param {
  constructor(log, name) {
    Object.assign(this, { log, name, value: 0 });
  }
  setValueAtTime(v, t) {
    this.log.push([this.name, 'set', v, t]);
  }
  exponentialRampToValueAtTime(v, t) {
    if (!(Math.abs(v) > 1.4e-45)) throw new RangeError('ramp to zero'); // what browsers do
    this.log.push([this.name, 'ramp', v, t]);
  }
  setTargetAtTime(v) {
    this.value = v;
  }
}
class Node {
  constructor(ctx, kind) {
    Object.assign(this, { ctx, kind });
  }
  connect(n) {
    return n;
  }
  start(t) {
    this.ctx.started.push([this.kind, this.type ?? '', +t.toFixed(3)]);
  }
  stop() {
    this.stopped = true;
  }
}
class FakeContext {
  currentTime = 10;
  sampleRate = 8000;
  destination = {};
  started = [];
  log = [];
  createGain() {
    const n = new Node(this, 'gain');
    n.gain = new Param(this.log, 'gain');
    return n;
  }
  createOscillator() {
    const n = new Node(this, 'osc');
    n.frequency = new Param(this.log, 'freq');
    return n;
  }
  createBufferSource() {
    return new Node(this, 'noise');
  }
  createBuffer(_c, len) {
    const d = new Float32Array(len);
    return { getChannelData: () => d };
  }
  resume() {
    return Promise.resolve();
  }
}
{
  const ctx = new FakeContext();
  const timers = [];
  const song = {
    stepSeconds: 0.1,
    steps: 4,
    notesAt: (i) => [{ wave: 'square', freq: midiToHz(69 + i), duration: 0.09, volume: 0.1 }],
  };
  const sink = new ChipAudioSink({
    songs: { tune: song },
    sfx: {
      zap: [
        { wave: 'square', freq: 300, to: 700, duration: 0.1, volume: 0.1 },
        { wave: 'noise', at: 0.05, duration: 0.1, volume: 0.2 },
      ],
    },
    createContext: () => ctx,
    setInterval: (f) => (timers.push(f), timers.length),
    clearInterval: (id) => (timers[id - 1] = null),
  });
  sink.startMusic('tune', 0);
  eq(ctx.started, [], 'silent until unlocked');
  sink.unlock();
  sink.startMusic('tune', 0.25); // starts mid-song: next step is 3
  eq(
    ctx.started.map((s) => s[2]),
    [10.05],
    'starts at step 3; only notes before the 0.15 s horizon are scheduled',
  );
  ok(
    ctx.log.some(([n, op, v]) => n === 'freq' && op === 'set' && Math.abs(v - midiToHz(72)) < 1e-9),
    'step 3 pitch',
  );
  ctx.currentTime = 10.32;
  timers[0]();
  eq(
    ctx.started.slice(1).map((s) => s[2]),
    [10.35, 10.45],
    'missed steps are skipped, not piled up; the song stays on the clock',
  );
  // 0.4.4 regression: a 1 s stall (a throttled background timer) schedules no pile-up.
  const before = ctx.started.length;
  ctx.currentTime = 11.32;
  timers[0]();
  const after = ctx.started.slice(before).map((s) => s[2]);
  ok(after.length <= 2 && new Set(after).size === after.length, 'no notes stacked at one instant');
  ctx.currentTime = 11.341; // 11.35 is due: within tolerance it still plays
  timers[0]();
  sink.stopMusic();
  eq(timers[0], null, 'scheduler stopped');
  sink.startMusic('missing', 0);
  sink.playSfx('zap');
  eq(
    ctx.started.slice(-2).map((s) => s[0]),
    ['osc', 'noise'],
  );
  ok(
    ctx.log.some(([n, op, v]) => n === 'freq' && op === 'ramp' && v === 700),
    'pitch slide',
  );
  // Regression: a note without `to` must not ramp its frequency (ramping to 0 throws).
  sink.playSfx('nope');
  const plain = new ChipAudioSink({
    sfx: { a: [{ wave: 'triangle', freq: 200, duration: 0.1, volume: 0.2 }] },
    createContext: () => new FakeContext(),
  });
  plain.unlock();
  plain.playSfx('a');
  ok(
    !plain.context.log.some(([n, op]) => n === 'freq' && op === 'ramp'),
    'no frequency ramp without a slide',
  );
  sink.setMuted(true);
  eq(sink.muted, true);
  const old = new FakeContext();
  old.resume = () => undefined;
  const legacy = new ChipAudioSink({ createContext: () => old });
  legacy.unlock();
  eq(legacy.context, old, 'resume() without a Promise does not throw');
  // 0.4.4: the context is suspended while the page is hidden.
  const page = Object.assign(new EventTarget(), { hidden: false });
  const pc = new FakeContext();
  const calls = [];
  pc.suspend = () => (calls.push('suspend'), Promise.resolve());
  pc.resume = () => (calls.push('resume'), Promise.resolve());
  new ChipAudioSink({ createContext: () => pc, page }).unlock();
  page.hidden = true;
  page.dispatchEvent(new Event('visibilitychange'));
  page.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
  eq(calls, ['resume', 'suspend', 'resume'], 'unlock, hide, show');
  const kept = [];
  const pc2 = Object.assign(new FakeContext(), { suspend: () => kept.push('suspend') });
  new ChipAudioSink({ createContext: () => pc2, page, pauseWhenHidden: false }).unlock();
  page.hidden = true;
  page.dispatchEvent(new Event('visibilitychange'));
  eq(kept, [], 'opt-out keeps playing');
  const none = new ChipAudioSink({ createContext: () => null });
  none.unlock();
  none.playSfx('x');
  eq(none.context, null, 'no Web Audio: silent no-op');
}

// ---- DOM input ----
const key = (type, code, repeat = false) =>
  Object.assign(new Event(type, { cancelable: true }), { code, repeat });
{
  const target = new EventTarget();
  class Button extends EventTarget {
    constructor(name) {
      super();
      this.dataset = { touch: name };
    }
    setPointerCapture(id) {
      this.captured = id;
    }
  }
  const jump = new Button('jump');
  const mapper = new InputMapper({
    Space: 1,
    ArrowLeft: 2,
    'touch-jump': 1,
    'pad-left': 2,
    'pad-a': 4,
  });
  let gestures = 0;
  const other = [];
  let pad = null;
  const input = bindInput(mapper, {
    keys: ['Space', 'ArrowLeft'],
    touchButtons: [jump],
    gamepad: STANDARD_GAMEPAD,
    target,
    getGamepads: () => [null, pad],
    onGesture: () => gestures++,
    onOtherKey: (code) => (other.push(code), code === 'KeyM'),
  });
  const down = key('keydown', 'Space');
  target.dispatchEvent(down);
  target.dispatchEvent(key('keydown', 'Space', true));
  eq([mapper.mask, down.defaultPrevented, gestures], [1, true, 2]);
  target.dispatchEvent(key('keyup', 'Space'));
  eq(
    mapper.sampleFrame(),
    {
      held: 0,
      edges: [
        { button: 1, down: true },
        { button: 1, down: false },
      ],
    },
    'tap recorded',
  );
  const m = key('keydown', 'KeyM');
  target.dispatchEvent(m);
  const t = key('keydown', 'Tab');
  target.dispatchEvent(t);
  eq([other, m.defaultPrevented, t.defaultPrevented], [['KeyM', 'Tab'], true, false]);
  jump.dispatchEvent(
    Object.assign(new Event('pointerdown', { cancelable: true }), { pointerId: 7 }),
  );
  eq([mapper.mask, jump.captured], [1, 7], 'touch button');
  const pe = (type, pointerId) =>
    Object.assign(new Event(type, { cancelable: true }), { pointerId });
  jump.dispatchEvent(pe('pointercancel', 7));
  eq(mapper.mask, 0);
  // 0.4.2: held until the last finger lifts.
  jump.dispatchEvent(pe('pointerdown', 1));
  jump.dispatchEvent(pe('pointerdown', 2));
  jump.dispatchEvent(pe('pointerup', 1));
  eq(mapper.mask, 1, 'one of two fingers lifted: still held');
  jump.dispatchEvent(pe('lostpointercapture', 2));
  eq(mapper.mask, 0, 'last finger lifted');
  const capture = jump.setPointerCapture;
  jump.setPointerCapture = () => {
    throw new Error('NotFoundError');
  };
  jump.dispatchEvent(pe('pointerdown', 9));
  eq(mapper.mask, 1, 'a failed pointer capture does not lose the press');
  jump.dispatchEvent(pe('pointerup', 9));
  jump.setPointerCapture = capture;
  jump.dispatchEvent(pe('pointerdown', 3));
  target.dispatchEvent(new Event('blur'));
  jump.dispatchEvent(pe('pointerdown', 4));
  jump.dispatchEvent(pe('pointerup', 4));
  eq(mapper.mask, 0, 'a finger forgotten at focus loss does not keep the button held');
  pad = { buttons: [{ pressed: true }], axes: [-0.9, 0] };
  input.poll();
  eq(mapper.mask, 2 | 4, 'gamepad stick and face button');
  pad = { buttons: [], axes: [0, 0] };
  input.poll();
  eq(mapper.mask, 0);
  pad = { buttons: [{ pressed: true }], axes: [0.9, 0] };
  input.poll();
  pad = null;
  input.poll();
  eq(mapper.mask, 0, 'unplugging the pad releases what it held');
  target.dispatchEvent(key('keydown', 'ArrowLeft'));
  target.dispatchEvent(new Event('blur'));
  eq(mapper.mask, 0, 'focus loss releases everything');
  target.dispatchEvent(key('keydown', 'ArrowLeft'));
  input.flush();
  eq(mapper.sampleFrame(), { held: 0 }, 'flush drops pending changes');
  input.dispose();
  target.dispatchEvent(key('keydown', 'Space'));
  eq(mapper.mask, 0, 'disposed');
}

// ---- canvas and loop ----
{
  const pal = Array.from({ length: 64 }, (_, i) => [i * 4, 0, 0]);
  const c = new NesConsole(pal);
  let created = 0,
    put = null;
  const ctx = {
    createImageData: (w, h) => (
      created++,
      { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
    ),
    putImageData: (img) => (put = img),
  };
  const canvas = new ConsoleCanvas(ctx);
  canvas.draw(c);
  canvas.draw(c);
  eq([created, put.data.length, put.data[3]], [1, 256 * 240 * 4, 255], 'one reused ImageData');
  eq([c.width, c.height], [256, 240], 'NesConsole is a RasterOutput');

  // Any console: an output of another size is drawn the same way; a size change makes a
  // new ImageData; a frame of the wrong length is refused.
  const other = {
    width: 320,
    height: 180,
    render: () => new Uint8ClampedArray(320 * 180 * 4).fill(7),
  };
  canvas.draw(other);
  eq([created, put.width, put.height, put.data[5]], [2, 320, 180, 7]);
  const el = { width: 0, height: 0 };
  fitCanvas(el, other);
  eq(el, { width: 320, height: 180 });
  assert.throws(
    () => canvas.draw({ width: 2, height: 2, render: () => new Uint8ClampedArray(3) }),
    RangeError,
  );
  checks++;
  // The old name still works.
  created = 0;
  new NesCanvas(ctx).draw(c);
  eq([created, put.width], [1, 256], 'NesCanvas (deprecated) still draws');

  const queue = [];
  const errors = [];
  let n = 0;
  const loop = runFrameLoop(
    () => {
      if (++n === 2) throw new Error('bad frame');
    },
    (cb) => queue.push(cb),
    (e) => errors.push(e.message),
  );
  for (let i = 0; i < 4; i++) queue.shift()(i * 16);
  eq([n, errors], [4, ['bad frame']], 'a throwing frame does not stop the loop');
  loop.stop();
  queue.shift()(100);
  eq([n, queue.length], [4, 0], 'stopped');
}

console.log(`PASS web 0.4.0 (${checks} checks)`);
