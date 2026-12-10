// 0.14.0: web host additions, run in Node with fakes. SaveSlots, DebugOverlay, ChipAudioSink samples/echo.
import assert from 'node:assert/strict';
import { SaveSlots, DebugOverlay, ChipAudioSink, broadcastLink } from '@rosie-engine/web';
import { RollbackSession } from '@rosie-engine/core';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);

class FakeStorage {
  constructor(limit = Infinity) {
    Object.assign(this, { map: new Map(), limit });
  }
  get length() {
    return this.map.size;
  }
  key(i) {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    if (v.length > this.limit) throw new Error('QuotaExceededError');
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}

// ---- SaveSlots ----
{
  const storage = new FakeStorage();
  let t = 100;
  const slots = new SaveSlots({ prefix: 'game:', storage, now: () => t++ });
  ok(slots.available);
  ok(slots.save('a', { frame: 3, inputs: [1, 2] }));
  ok(slots.save('b', { frame: 9, inputs: [] }));
  storage.setItem('other', 'x');
  storage.setItem('game:broken', '{not json');
  eq(slots.load('a'), { frame: 3, inputs: [1, 2] }, 'round trip');
  eq(slots.load('missing'), null);
  eq(slots.load('broken'), null, 'unparseable slot reads as missing');
  eq(
    slots.list().map((s) => [s.name, s.savedAt]),
    [
      ['b', 101],
      ['a', 100],
    ],
    'newest first, own prefix only',
  );
  slots.remove('a');
  eq(slots.load('a'), null, 'removed');

  const coded = new SaveSlots({
    prefix: 'c:',
    storage,
    encode: (v) => v.join(','),
    decode: (d) => d.split(',').map(Number),
  });
  coded.save('x', [1, 2, 3]);
  ok(storage.getItem('c:x').includes('"1,2,3"'), 'encode is applied');
  eq(coded.load('x'), [1, 2, 3], 'decode is applied');

  const full = new SaveSlots({ prefix: 'f:', storage: new FakeStorage(10) });
  eq(full.save('x', { big: 'data' }), false, 'quota errors return false');
  const none = new SaveSlots({ prefix: 'n:', storage: null });
  eq([none.available, none.save('x', 1), none.load('x'), none.list()], [false, false, null, []]);
  assert.throws(() => new SaveSlots({ prefix: '' }), RangeError);
  checks++;
}

// ---- DebugOverlay ----
{
  const listeners = new Map();
  const appended = [];
  const doc = {
    body: { appendChild: (e) => appended.push(e) },
    createElement: () => ({
      textContent: '',
      hidden: false,
      style: { cssText: '' },
      attrs: {},
      removed: false,
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
      remove() {
        this.removed = true;
      },
    }),
    addEventListener: (t, f) => listeners.set(t, f),
    removeEventListener: (t, f) => listeners.get(t) === f && listeners.delete(t),
  };
  const session = {
    harness: { frame: 120 },
    lastHash: '0123456789abcdef',
    recordBytes: 2048,
    rewindable: 60,
    replaying: null,
  };
  const dropped = [];
  const o = new DebugOverlay({
    session: () => session,
    document: doc,
    onTapeDrop: (text, name) => dropped.push([text, name]),
    extra: () => ['scene field'],
  });
  const el = appended[0];
  ok(el && el.hidden && el.attrs['aria-hidden'] === 'true', 'appended, hidden by default');
  for (let i = 0; i <= 60; i++) o.frame(1000 + i * (1000 / 60), i % 10 === 0 ? 2 : 0.5);
  eq(el.textContent, '', 'nothing is written while hidden');
  let prevented = 0;
  const key = (code, repeat = false) =>
    listeners.get('keydown')({ code, repeat, preventDefault: () => prevented++ });
  key('KeyA');
  key('Backquote');
  ok(o.visible && prevented === 1, 'the toggle key shows it');
  key('Backquote', true);
  ok(o.visible, 'key repeat is ignored');
  o.frame(1000 + 61 * (1000 / 60), 0.5);
  eq(
    el.textContent.split('\n'),
    [
      'frame 120 · hash 0123456789abcdef',
      '60 fps · work 0.50 ms, p95 2.00 ms',
      'records 2.0 kB · rewind 60 frames',
      'scene field',
    ],
    'readout',
  );
  session.replaying = { frame: 7, hash: 'ffff' };
  o.frame(2100);
  ok(!el.textContent.includes('replay'), 'updates at most every 250 ms');
  o.frame(2300);
  ok(el.textContent.includes('replay frame 7 · hash ffff'), 'replay line');
  const file = { name: 'run.json', text: async () => '{"tape":1}' };
  let dropPrevented = false;
  listeners.get('drop')({
    dataTransfer: { files: [file] },
    preventDefault: () => (dropPrevented = true),
  });
  await new Promise((r) => setTimeout(r, 0));
  eq([dropPrevented, dropped], [true, [['{"tape":1}', 'run.json']]], 'tape drop');
  o.dispose();
  ok(el.removed && listeners.size === 0, 'dispose removes the panel and listeners');
}

// ---- ChipAudioSink: samples, echo, muted channels ----
{
  const made = [];
  class FakeParam {
    constructor() {
      Object.assign(this, { value: 0, events: [] });
    }
    setValueAtTime(v, t) {
      this.events.push(['set', v, t]);
    }
    exponentialRampToValueAtTime(v, t) {
      this.events.push(['ramp', v, t]);
    }
    setTargetAtTime(v) {
      this.value = v;
    }
  }
  class FakeNode {
    constructor(kind) {
      Object.assign(this, { kind, to: [] });
      made.push(this);
    }
    connect(n) {
      this.to.push(n);
      return n;
    }
    start(t) {
      this.started = t;
    }
    stop(t) {
      this.stopped = t ?? true;
    }
  }
  const ctx = {
    currentTime: 1,
    sampleRate: 1000,
    destination: new FakeNode('destination'),
    createGain: () => Object.assign(new FakeNode('gain'), { gain: new FakeParam() }),
    createDelay: () => Object.assign(new FakeNode('delay'), { delayTime: new FakeParam() }),
    createBiquadFilter: () => Object.assign(new FakeNode('filter'), { frequency: new FakeParam() }),
    createOscillator: () =>
      Object.assign(new FakeNode('osc'), { frequency: new FakeParam(), type: '' }),
    createBufferSource: () =>
      Object.assign(new FakeNode('buffer'), { playbackRate: new FakeParam(), loop: false }),
    createBuffer: (ch, n, rate) => {
      const d = new Float32Array(n);
      return { length: n, sampleRate: rate, getChannelData: () => d };
    },
    resume() {},
  };
  const timers = [];
  const sink = new ChipAudioSink({
    createContext: () => ctx,
    pauseWhenHidden: false,
    setInterval: (f) => (timers.push(f), timers.length),
    clearInterval: () => {},
    samples: { flute: { data: [0, 0.5, 1, 0.5, 0, -0.5], rate: 8000, root: 440, loopStart: 2 } },
    echo: { delay: 0.25, feedback: 0.5, mix: 0.3, lowpass: 3000 },
    songs: {
      tune: {
        stepSeconds: 0.5,
        steps: 2,
        notesAt: (i) => [
          { sample: 'flute', freq: 880, channel: 0, duration: 0.4, volume: 0.5 },
          { wave: 'triangle', freq: 110, channel: 1, duration: 0.4, volume: 0.5 },
          ...(i === 0 ? [{ freq: 220, duration: 0.2, volume: 0.2 }] : []),
        ],
      },
    },
    sfx: { ding: [{ sample: 'flute', to: 220, duration: 0.3, volume: 1 }] },
  });
  sink.unlock();
  const delay = made.find((n) => n.kind === 'delay');
  const filter = made.find((n) => n.kind === 'filter');
  eq([delay.delayTime.value, filter.frequency.value, filter.type], [0.25, 3000, 'lowpass'], 'echo');
  ok(
    delay.to.some((n) => n.kind === 'gain' && n.gain.value === 0.5 && n.to.includes(delay)),
    'feedback loop',
  );
  sink.startMusic('tune', 0);
  const sources = () => made.filter((n) => n.kind === 'buffer' || n.kind === 'osc');
  const first = sources();
  eq(
    first.map((n) => n.kind),
    ['buffer', 'osc', 'osc'],
    'sample, triangle, default square',
  );
  const flute = first[0];
  eq([flute.loop, flute.loopStart, flute.loopEnd], [true, 2 / 8000, 6 / 8000], 'loop points');
  eq(flute.playbackRate.events[0], ['set', 2, 1], 'pitched up an octave');
  eq(first[2].type, 'square', 'wave defaults to square');
  eq(
    [flute.buffer.sampleRate, [...flute.buffer.getChannelData(0)]],
    [8000, [0, 0.5, 1, 0.5, 0, -0.5]],
    'the sample is copied into a buffer at its own rate',
  );
  sink.setMutedChannels(1); // channel 0 (the flute) muted
  eq(sink.mutedChannels, 1);
  ctx.currentTime = 1.4;
  timers[0]();
  const second = sources().slice(first.length);
  eq(
    second.map((n) => n.kind),
    ['osc'],
    'the muted channel does not start; channel 1 does',
  );
  sink.playSfx('ding');
  const ding = sources().at(-1);
  eq(
    ding.playbackRate.events,
    [
      ['set', 1, 1.4],
      ['ramp', 0.5, 1.7],
    ],
    'root pitch, slide down',
  );
  assert.throws(
    () => new ChipAudioSink({ samples: { x: { data: [1], rate: 0, root: 1 } } }),
    RangeError,
  );
  assert.throws(
    () => new ChipAudioSink({ samples: { x: { data: [1, 2], rate: 1, root: 1, loopStart: 5 } } }),
    /loop/,
  );
  assert.throws(() => new ChipAudioSink({ echo: { delay: 2, feedback: 0, mix: 0 } }), /echo/);
  checks += 3;
}

// ---- broadcastLink: two RollbackSessions over a fake BroadcastChannel ----
{
  const channels = [];
  const open = (name) => {
    const c = {
      name,
      onmessage: null,
      closed: false,
      postMessage(m) {
        for (const o of channels)
          if (o !== c && o.name === name && !o.closed) o.inbox.push(structuredClone(m));
      },
      close() {
        this.closed = true;
      },
      inbox: [],
    };
    channels.push(c);
    return c;
  };
  const Game = {
    init: () => ({ sum: [0, 0] }),
    step: (s, inputs) => (inputs.forEach((x, i) => (s.sum[i] += x)), []),
    present() {},
    snapshot: (s) => structuredClone(s),
    restore: (d) => structuredClone(d),
  };
  const peers = [];
  const links = [0, 1].map((p) => broadcastLink('duel', (m) => peers[p].receive(m), open));
  for (const p of [0, 1])
    peers.push(
      new RollbackSession({
        game: Game,
        output: {},
        start: 0,
        players: 2,
        local: p,
        idleInput: 0,
        send: links[p].send,
      }),
    );
  for (let t = 0; t < 60; t++) {
    for (const c of channels) for (const m of c.inbox.splice(0)) c.onmessage?.({ data: m });
    peers.forEach((x, p) => x.tick(p + 1));
  }
  eq(
    peers[0].harness.tape.inputs.slice(0, 40),
    peers[1].harness.tape.inputs.slice(0, 40),
    'same tape',
  );
  ok(peers[0].confirmedFrame > 40);
  const warn = console.warn;
  let warned = 0;
  console.warn = () => warned++;
  channels[0].onmessage({ data: { from: 7 } });
  console.warn = warn;
  eq(warned, 1, 'a bad message is reported, not thrown');
  links[0].close();
  ok(channels[0].closed && channels[0].onmessage === null, 'closed');
}

console.log(`PASS web host 0.14.0 (${checks} checks)`);
