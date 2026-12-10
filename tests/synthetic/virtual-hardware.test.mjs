// Synthetic tests for stage A: VirtualPpu, PpuRenderer, VirtualApu/AudioSync, ObjectTable,
// StateHash, InputMapper and GameHarness, ending with a small made-up game run end to end.
import assert from 'node:assert/strict';
import { VirtualPpu } from '@rosie-engine/nes';
import { PpuRenderer } from '@rosie-engine/nes';
import { VirtualApu, AudioSync } from '@rosie-engine/nes';
import { NesConsole, blitFrame } from '@rosie-engine/nes';
import { NES_BUTTON, NES_OPPOSITES, DEFAULT_KEYBOARD } from '@rosie-engine/nes';
import { defineObjectTable, STOP_VISIT } from '@rosie-engine/core';
import { stateHash, canonicalString } from '@rosie-engine/core';
import { InputMapper, inputEdges, cancelOpposites } from '@rosie-engine/core';
import { GameHarness, replayHashes, firstDivergence, RealtimeDriver } from '@rosie-engine/core';
import { syntheticChr, expectedPixel } from './chr-tile.mjs';

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};
const throws = (fn, err) => {
  assert.throws(fn, err);
  checks++;
};
const system = Array.from({ length: 64 }, (_, i) => [i, 0, 0]);

// VirtualPpu address space -----------------------------------------------------
{
  const ppu = new VirtualPpu('vertical');
  ppu.write(0x3f10, 0x61);
  eq(
    [ppu.read(0x3f00), ppu.read(0x3f10)],
    [0x21, 0x21],
    'sprite backdrop cell mirrors 0x3F00, 6 bits',
  );
  ppu.write(0x3f11, 5);
  eq([ppu.read(0x3f01), ppu.read(0x3f11)], [0, 5], 'other sprite entries are separate');
  ppu.write(0x3f3c, 9);
  eq(ppu.read(0x3f0c), 9, 'palette repeats every 32 and 0x1C mirrors 0x0C');
  ppu.write(0x2005, 7);
  eq([ppu.read(0x2805), ppu.read(0x2405), ppu.read(0x3005)], [7, 0, 7], 'vertical mirroring');
  const h = new VirtualPpu('horizontal');
  h.write(0x2005, 7);
  eq([h.read(0x2405), h.read(0x2805)], [7, 0], 'horizontal mirroring');
  const four = new VirtualPpu('four');
  [0x2000, 0x2400, 0x2800, 0x2c00].forEach((a, i) => four.write(a, i + 1));
  eq(
    [0x2000, 0x2400, 0x2800, 0x2c00].map((a) => four.read(a)),
    [1, 2, 3, 4],
    'four-screen',
  );
  const s0 = new VirtualPpu('single1');
  s0.write(0x2c00, 3);
  eq([s0.read(0x2000), s0.vram[1024]], [3, 3], 'single-screen uses one page');
  ppu.write(0x2000, [1, 2, 3], 32);
  eq([ppu.read(0x2000), ppu.read(0x2020), ppu.read(0x2040)], [1, 2, 3], 'increment 32');
  ppu.write(0x3fff, [0x11, 0xab]);
  eq([ppu.read(0x3f1f), ppu.chr[0]], [0x11, 0xab], 'address wraps to 0x0000');
  const r = ppu.revisions;
  eq([r.chr, r.vram, r.palette], [1, 2, 4], 'one revision per write call per region');
  ppu.applyWrites([{ address: 0x23c0, bytes: [0xe4] }]);
  eq(ppu.read(0x23c0), 0xe4);
  ppu.setOamEntries([{ x: 10, y: 20, tile: 3, attr: 0xff, slot: 0 }]);
  eq([...ppu.oam.slice(0, 8)], [20, 3, 0xe3, 10, 255, 255, 255, 255], 'unused attr bits cleared');
  throws(() => ppu.setOamBytes(new Uint8Array(10)), RangeError);
  ppu.setScroll(-1, 500);
  eq([ppu.scrollX, ppu.scrollY], [511, 20], 'scroll wraps to the 512x480 plane');
  const snap = ppu.snapshot();
  const copy = new VirtualPpu('horizontal');
  copy.restore(JSON.parse(JSON.stringify(snap)));
  eq(copy.snapshot(), snap, 'snapshot round trip through JSON');
  throws(() => copy.restore({ ...snap, chr: [] }), RangeError);
}

// PpuRenderer ---------------------------------------------------------------------
function solidTile(chr, base, color) {
  chr.fill(color & 1 ? 0xff : 0, base, base + 8);
  chr.fill(color & 2 ? 0xff : 0, base + 8, base + 16);
}
function scene(mirroring = 'vertical') {
  const ppu = new VirtualPpu(mirroring);
  solidTile(ppu.chr, 1 * 16, 1); // bg tile 1: color 1
  solidTile(ppu.chr, 2 * 16, 2); // tile 2: color 2
  ppu.write(0x3f00, [0x0f, 0x11, 0x12, 0x13, 0x0f, 0x21, 0x22, 0x23]);
  ppu.write(0x3f10, [0x0f, 0x31, 0x2a, 0x33, 0x0f, 0x35, 0x36, 0x37]);
  return ppu;
}
const render = (ppu, opts = {}) => {
  const out = new Uint8ClampedArray(256 * 240 * 4),
    indices = new Uint8Array(256 * 240);
  const r = new PpuRenderer();
  r.render(ppu, system, out, { ...opts, indices });
  return { out, indices, at: (x, y) => indices[y * 256 + x], r };
};
{
  const ppu = scene();
  eq(render(ppu).at(100, 100), 0x0f, 'empty nametable shows the backdrop');
  ppu.write(0x2000, new Array(960).fill(1));
  let f = render(ppu);
  eq([f.at(0, 0), f.at(255, 239), f.out[0], f.out[3]], [0x11, 0x11, 0x11, 255]);
  ppu.write(0x23c0, 0b01); // top-left 16x16 uses palette 1
  f = render(ppu);
  eq(
    [f.at(0, 0), f.at(15, 15), f.at(16, 0), f.at(0, 16)],
    [0x21, 0x21, 0x11, 0x11],
    'attribute quadrant',
  );
  ppu.mask.backgroundLeft = false;
  eq([render(ppu).at(7, 50), render(ppu).at(8, 50)], [0x0f, 0x11], 'left 8 pixels hidden');
  ppu.mask.backgroundLeft = true;
  ppu.mask.showBackground = false;
  eq(render(ppu).at(50, 50), 0x0f, 'background off');
}
{
  // Tile 1 only in logical nametable 1 (0x2400); vertical mirroring puts it to the right.
  const ppu = scene('vertical');
  ppu.write(0x2400, new Array(960).fill(1));
  eq(render(ppu).at(100, 100), 0x0f);
  ppu.setScroll(256, 0);
  eq(render(ppu).at(100, 100), 0x11, 'scrolled onto the second nametable');
  ppu.setScroll(128, 0);
  let f = render(ppu);
  eq([f.at(127, 5), f.at(128, 5)], [0x0f, 0x11], 'half and half');
  ppu.setScroll(384, 0);
  f = render(ppu);
  eq([f.at(127, 5), f.at(128, 5)], [0x11, 0x0f], 'horizontal wrap back to nametable 0');
  ppu.setScroll(256, 240);
  eq(render(ppu).at(5, 5), 0x11, 'vertical: nametable 3 mirrors 1');
  f = render(ppu, { scanlineScroll: (y) => (y < 16 ? { x: 0, y: 0 } : undefined) });
  eq([f.at(5, 15), f.at(5, 16)], [0x0f, 0x11], 'split screen per scanline');
  ppu.setScroll(0, 232);
  ppu.write(0x2000, new Array(32).fill(1)); // only the first tile row of nametable 0
  f = render(ppu);
  eq(
    [f.at(5, 7), f.at(5, 8), f.at(5, 15), f.at(5, 16)],
    [0x0f, 0x11, 0x11, 0x0f],
    'y wraps across 240',
  );
}
{
  const ppu = scene();
  const spr = (i, x, y, tile, attr) => ppu.oam.set([y, tile, attr, x], i * 4);
  spr(0, 20, 9, 2, 0);
  let f = render(ppu);
  eq(
    [f.at(20, 9), f.at(20, 10), f.at(27, 17), f.at(28, 10)],
    [0x0f, 0x2a, 0x2a, 0x0f],
    'top line is Y+1',
  );
  // Behind background: hidden over opaque background, visible over transparent.
  ppu.write(0x2000, [1, 1, 1, 1]); // tiles x 0..31 on row 0..7
  ppu.write(0x2060, new Array(32).fill(1)); // row 3: y 24..31
  spr(0, 20, 20, 2, 0x20);
  f = render(ppu);
  eq([f.at(20, 23), f.at(20, 24)], [0x2a, 0x11], 'behind-background priority');
  spr(1, 20, 20, 2, 1); // later sprite, in front, same place
  f = render(ppu);
  eq([f.at(20, 24), f.at(20, 23)], [0x11, 0x2a], 'lower index wins even when behind');
  spr(0, 20, 20, 2, 0);
  eq(render(ppu).at(20, 23), 0x2a, 'lower index drawn over a later sprite');
  ppu.mask.spritesLeft = false;
  spr(0, 4, 100, 2, 0);
  f = render(ppu);
  eq(
    [f.at(7, 101), f.at(8, 101), f.at(11, 101)],
    [0x0f, 0x2a, 0x2a],
    'left 8 sprite pixels hidden',
  );
  ppu.mask.spritesLeft = true;
  ppu.mask.showSprites = false;
  eq(render(ppu).at(20, 23), 0x0f, 'sprites off');
}
{
  const ppu = scene();
  for (let i = 0; i < 9; i++) ppu.oam.set([99, 2, 0, i * 10], i * 4);
  let f = render(ppu);
  eq(
    [f.at(70, 100), f.at(80, 100), f.r.droppedSprites],
    [0x2a, 0x0f, 8],
    'ninth sprite on a line is dropped',
  );
  f = render(ppu, { spriteLimit: false });
  eq(f.at(80, 100), 0x2a, 'limit can be disabled');
  ppu.oam.fill(0xff);
  ppu.oam.set([200, 2, 0, 252], 0);
  eq(render(ppu).at(255, 205), 0x2a, 'sprite clipped at the right edge');
}
{
  // Flips, using the diagonal test tile.
  const ppu = scene();
  ppu.chr.set(syntheticChr().slice(0, 16), 3 * 16);
  ppu.write(0x3f10, [0x0f, 0x31, 0x32, 0x33]);
  const want = (c) => (c ? 0x30 + c : 0x0f);
  for (const [attr, fx, fy] of [
    [0, 0, 0],
    [0x40, 1, 0],
    [0x80, 0, 1],
    [0xc0, 1, 1],
  ]) {
    ppu.oam.fill(0xff);
    ppu.oam.set([49, 3, attr, 40], 0);
    const f = render(ppu);
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++)
        eq(
          f.at(40 + x, 50 + y),
          want(expectedPixel(fx ? 7 - x : x, fy ? 7 - y : y)),
          `flip ${attr} ${x},${y}`,
        );
  }
  // 8x16: tile byte bit 0 selects the table, the pair is (tile & ~1, +1).
  ppu.control.spriteHeight = 16;
  solidTile(ppu.chr, 4096 + 6 * 16, 1);
  solidTile(ppu.chr, 4096 + 7 * 16, 3);
  ppu.oam.fill(0xff);
  ppu.oam.set([59, 7, 0, 100], 0);
  let f = render(ppu);
  eq(
    [f.at(100, 60), f.at(100, 67), f.at(100, 68), f.at(100, 75), f.at(100, 76)],
    [0x31, 0x31, 0x33, 0x33, 0x0f],
    '8x16',
  );
  ppu.oam.set([59, 7, 0x80, 100], 0);
  f = render(ppu);
  eq([f.at(100, 60), f.at(100, 75)], [0x33, 0x31], '8x16 vertical flip swaps halves');
  throws(() => new PpuRenderer().render(ppu, system, new Uint8ClampedArray(4)), RangeError);
  // RGBA matches the system palette for every pixel, with aligned and unaligned buffers.
  const colors = Array.from({ length: 64 }, (_, i) => [i * 3, 255 - i, (i * 7) & 255]);
  ppu.write(
    0x2000,
    Array.from({ length: 960 }, (_, i) => i & 3),
  );
  ppu.chr.set(syntheticChr().slice(0, 64), 0);
  for (const offset of [0, 1]) {
    const buf = new Uint8ClampedArray(256 * 240 * 4 + offset).subarray(offset);
    const idx = new Uint8Array(256 * 240);
    new PpuRenderer().render(ppu, colors, buf, { indices: idx });
    let ok = true;
    for (let p = 0; p < idx.length && ok; p++) {
      const c = colors[idx[p]];
      ok =
        buf[p * 4] === c[0] &&
        buf[p * 4 + 1] === c[1] &&
        buf[p * 4 + 2] === c[2] &&
        buf[p * 4 + 3] === 255;
    }
    eq(ok, true, `RGBA output, buffer offset ${offset}`);
  }
}

// VirtualApu and AudioSync -----------------------------------------------------------
{
  const apu = new VirtualApu();
  const calls = [];
  const sink = {
    startMusic: (t, s) => calls.push(['start', t, +s.toFixed(3)]),
    stopMusic: () => calls.push(['stop']),
    playSfx: (id, s) => calls.push(['sfx', id, +s.toFixed(3)]),
    stopSfx: () => calls.push(['sfxStop']),
    setMutedChannels: (m) => calls.push(['mute', m]),
  };
  const sync = new AudioSync(sink, 60);
  const frame = () => {
    apu.tick();
    sync.apply(apu);
  };
  apu.playMusic('track-a');
  sync.apply(apu);
  eq(calls.splice(0), [['start', 'track-a', 0]]);
  for (let i = 0; i < 30; i++) frame();
  eq([calls.length, apu.music.position], [0, 30], 'steady playback sends nothing');
  apu.pauseMusic();
  frame();
  eq([calls.splice(0), apu.music.position], [[['stop']], 30], 'pause holds the position');
  apu.resumeMusic();
  sync.apply(apu);
  eq(calls.splice(0), [['start', 'track-a', 0.5]], 'resume from the held position');
  frame();
  const saved = apu.snapshot();
  for (let i = 0; i < 10; i++) frame();
  calls.length = 0;
  apu.restore(saved);
  sync.apply(apu);
  eq(calls.splice(0), [['stop'], ['start', 'track-a', 0.517]], 'position jump restarts');
  sync.apply(apu);
  eq(calls.length, 0, 'applying twice in one frame sends nothing');
  const later = apu.snapshot();
  apu.restore({
    ...later,
    frame: later.frame - 5,
    music: { ...later.music, position: later.music.position - 5 },
  });
  sync.apply(apu);
  eq(
    calls.splice(0),
    [['stop'], ['start', 'track-a', 0.433]],
    'going back in time restarts even if frame and position move together',
  );
  eq(apu.playSfx({ id: 'hit', priority: 2, mask: 0b0010, frames: 6 }), true);
  sync.apply(apu);
  eq(calls.splice(0), [
    ['sfx', 'hit', 0.1],
    ['mute', 2],
  ]);
  eq(apu.playSfx({ id: 'low', priority: 1, mask: 1, frames: 6 }), false, 'lower priority refused');
  eq(
    apu.playSfx({ id: 'big', priority: 2, mask: 0b0100, frames: 3 }),
    true,
    'equal priority replaces',
  );
  sync.apply(apu);
  eq(calls.splice(0), [['sfxStop'], ['sfx', 'big', 0.05], ['mute', 4]]);
  frame();
  frame();
  eq([calls.length, apu.mutedChannels], [0, 4]);
  frame();
  eq(
    [calls.splice(0), apu.sfx, apu.mutedChannels],
    [[['sfxStop'], ['mute', 0]], null, 0],
    'effect expires by frame count',
  );
  apu.stopMusic();
  sync.apply(apu);
  eq(calls.splice(0), [['stop']]);
  sync.reset();
  apu.playMusic('b', 60);
  sync.apply(apu);
  eq(calls.splice(0), [['start', 'b', 1]]);
  throws(() => apu.playSfx({ id: 'x', priority: 0, mask: 0, frames: 0 }), RangeError);
  throws(() => apu.playMusic('x', -1), RangeError);
  throws(() => new AudioSync(sink, 0), RangeError);
  apu.stopSfx();
  const copy = new VirtualApu();
  copy.restore(JSON.parse(JSON.stringify(apu.snapshot())));
  eq(copy.snapshot(), apu.snapshot());
}

// ObjectTable ----------------------------------------------------------------------------
{
  const t = defineObjectTable(4, { type: 'u8', x: 'i32', vx: 'i16', f: 'f64' });
  eq(t.spawn(0, 3, { type: 7, x: -5 }), 0);
  eq(t.spawn(3, 0), 3, 'reverse search');
  eq(t.spawn(0, 3), 1);
  eq([t.count, t.get(0)], [3, { type: 7, x: -5, vx: 0, f: 0 }]);
  t.set(1, { vx: 40000, type: 300, f: 1.5 });
  eq(t.get(1), { type: 44, x: 0, vx: -25536, f: 1.5 }, 'integer fields wrap to their width');
  const seen = [];
  t.forEachActive(3, 0, (s) => {
    seen.push(s);
  });
  eq(seen, [3, 1, 0]);
  // Only STOP_VISIT stops; a callback that happens to return false keeps going.
  const all = [];
  t.forEachActive(0, 3, (s) => (all.push(s), false));
  eq(all, [0, 1, 3]);
  const first = [];
  t.forEachActive(0, 3, (s) => (first.push(s), STOP_VISIT));
  eq(first, [0]);
  t.fields.x[3] = 99;
  t.despawn(3);
  eq(t.spawn(3, 3), 3);
  eq(t.fields.x[3], 0, 'spawn zeroes reused slots');
  t.spawn();
  eq(t.spawn(), -1, 'full');
  t.place(2, { x: 1 });
  eq(t.get(2).x, 1);
  const snap = JSON.parse(JSON.stringify(t.snapshot()));
  const u = defineObjectTable(4, { type: 'u8', x: 'i32', vx: 'i16', f: 'f64' });
  u.restore(snap);
  eq(u.snapshot(), t.snapshot());
  t.clear();
  eq([t.count, t.fields.x[0]], [0, 0]);
  throws(() => defineObjectTable(0, { a: 'u8' }), RangeError);
  throws(() => defineObjectTable(2, {}), RangeError);
  throws(() => defineObjectTable(2, { a: 'u7' }), RangeError);
  throws(() => t.set(0, { nope: 1 }), RangeError);
  throws(() => t.get(9), RangeError);
  throws(() => u.restore({ ...snap, capacity: 3 }), RangeError);
  throws(() => u.restore({ ...snap, fields: { ...snap.fields, x: [] } }), RangeError);
}

// StateHash -------------------------------------------------------------------------------
{
  eq(stateHash({ a: 1, b: [2, 3] }), stateHash({ b: [2, 3], a: 1 }), 'key order does not matter');
  eq(
    stateHash({ a: Uint8Array.of(1, 2) }),
    stateHash({ a: [1, 2] }),
    'typed arrays hash as arrays',
  );
  eq(stateHash(0) === stateHash(-0), true);
  eq(stateHash({ a: 1 }) === stateHash({ a: 2 }), false);
  eq(stateHash('1') === stateHash(1), false);
  eq(
    canonicalString({ s: 'x', n: null, t: true, f: false, z: NaN }),
    '{"f":f,"n":n,"s":"x","t":t,"z":NaN}',
  );
  eq(/^[0-9a-f]{16}$/.test(stateHash([1])), true);
  throws(() => stateHash({ f() {} }), /unhashable function/);
  throws(() => stateHash({ a: undefined }), /undefined/);
  throws(() => stateHash(new Map()), /non-plain/);
  throws(() => stateHash(10n), /unhashable/);
  const cyc = {};
  cyc.self = cyc;
  throws(() => stateHash(cyc), /cycle/);
  const shared = [1];
  eq(
    stateHash({ a: shared, b: shared }),
    stateHash({ a: [1], b: [1] }),
    'shared (non-cyclic) references are fine',
  );
}

// InputMapper -----------------------------------------------------------------------------------
{
  const m = new InputMapper({ ...DEFAULT_KEYBOARD, KeyJ: NES_BUTTON.A });
  m.press('KeyX');
  m.press('KeyJ');
  m.press('ArrowLeft');
  m.press('Unbound');
  eq(m.mask, NES_BUTTON.A | NES_BUTTON.Left);
  m.release('KeyX');
  eq(m.mask, NES_BUTTON.A | NES_BUTTON.Left, 'still held through the other key');
  m.releaseAll();
  eq(m.mask, 0);
  m.rebind({ KeyQ: 4 });
  m.press('KeyQ');
  eq(m.mask, 4);
  eq(inputEdges(0b0110, 0b0011), { pressed: 0b0001, released: 0b0100 });
  const lr = NES_BUTTON.Left | NES_BUTTON.Right | NES_BUTTON.A;
  eq(cancelOpposites(lr, NES_OPPOSITES), NES_BUTTON.A);
}

// A made-up game on the harness -------------------------------------------------------------
const Bouncers = {
  init(seed) {
    return {
      rng: seed >>> 0 || 1,
      tick: 0,
      prev: 0,
      table: defineObjectTable(16, { type: 'u8', x: 'i32', y: 'i32', vx: 'i16', vy: 'i16' }),
    };
  },
  step(s, input) {
    const events = [];
    const next = () => (s.rng = (Math.imul(s.rng, 1103515245) + 12345) >>> 0) >>> 16;
    const { pressed } = inputEdges(s.prev, input);
    s.prev = input;
    s.tick++;
    const t = s.table;
    if (pressed & NES_BUTTON.A) {
      const slot = t.spawn(0, 15, {
        type: 1,
        x: (next() % 240) << 8,
        y: (next() % 200) << 8,
        vx: (next() % 512) - 256,
        vy: (next() % 512) - 256,
      });
      if (slot >= 0) events.push({ type: 'spawn', slot });
    }
    const push = input & NES_BUTTON.Right ? 16 : input & NES_BUTTON.Left ? -16 : 0;
    t.forEachActive(0, 15, (i) => {
      const f = t.fields;
      f.vx[i] += push;
      f.x[i] += f.vx[i];
      f.y[i] += f.vy[i];
      if (f.x[i] < 0 || f.x[i] > 248 << 8) {
        f.vx[i] = -f.vx[i];
        f.x[i] = Math.max(0, Math.min(248 << 8, f.x[i]));
        events.push({ type: 'bounce', slot: i });
      }
      if (f.y[i] < 0 || f.y[i] > 224 << 8) {
        f.vy[i] = -f.vy[i];
        f.y[i] = Math.max(0, Math.min(224 << 8, f.y[i]));
        events.push({ type: 'bounce', slot: i });
      }
    });
    // B removes the highest active object only.
    if (input & NES_BUTTON.B) t.forEachActive(15, 0, (i) => (t.despawn(i), STOP_VISIT));
    return events;
  },
  present(s, events, nes) {
    // Background and palette are written once: a delta write, so restore needs the output snapshot.
    if (s.tick === 1) {
      nes.ppu.chr.set(syntheticChr().slice(0, 16), 0);
      for (let i = 0; i < 16; i++) nes.ppu.chr[16 + i] = 0xff;
      nes.ppu.write(0x3f00, [0x0f, 0x01, 0x02, 0x03, 0x0f, 0x11, 0x12, 0x13]);
      nes.ppu.write(0x3f10, [0x0f, 0x21, 0x22, 0x23]);
      nes.ppu.write(
        0x2000,
        Array.from({ length: 960 }, (_, i) => (i % 7 === 0 ? 1 : 0)),
      );
      nes.apu.playMusic('loop');
    }
    nes.ppu.setScroll(s.tick, 0);
    const entries = [];
    s.table.forEachActive(0, 15, (i) => {
      entries.push({
        x: s.table.fields.x[i] >> 8,
        y: s.table.fields.y[i] >> 8,
        tile: 0,
        attr: i & 3,
        slot: i,
      });
    });
    nes.ppu.setOamEntries(entries);
    for (const e of events)
      if (e.type === 'bounce')
        nes.apu.playSfx({ id: 'bounce', priority: 1, mask: 0b1000, frames: 4 });
    nes.apu.tick();
  },
  snapshot: (s) => ({ rng: s.rng, tick: s.tick, prev: s.prev, table: s.table.snapshot() }),
  restore(d) {
    const s = Bouncers.init(1);
    Object.assign(s, { rng: d.rng, tick: d.tick, prev: d.prev });
    s.table.restore(d.table);
    return s;
  },
};
{
  let seed = 5;
  const rnd = () => (seed = (Math.imul(seed, 48271) + 1) >>> 0) >>> 24;
  const tapeInputs = Array.from({ length: 600 }, () => {
    const r = rnd();
    return (r & 3) === 0 ? NES_BUTTON.A : r > 250 ? NES_BUTTON.B : r & 64 ? NES_BUTTON.Right : 0;
  });
  const nes = new NesConsole(system);
  const h = new GameHarness(Bouncers, nes, 1234);
  const hashes = [];
  let bounces = 0;
  let mid;
  for (const [n, input] of tapeInputs.entries()) {
    bounces += h.advance(input).filter((e) => e.type === 'bounce').length;
    hashes.push(h.hash());
    if (n === 299) mid = JSON.parse(JSON.stringify(h.snapshot()));
  }
  const finalFrame = Buffer.from(nes.render()).toString('base64');
  eq(
    [h.frame, h.tape.inputs.length, bounces > 20, h.state.table.count > 0],
    [600, 600, true, true],
    'the run exercises spawning and bouncing',
  );
  eq(
    firstDivergence(hashes, replayHashes(Bouncers, h.tape)),
    0,
    'replay without presentation matches every frame',
  );

  // Restore at frame 300 into a fresh console and finish the tape: same state and same pixels.
  const nes2 = new NesConsole(system);
  const h2 = GameHarness.restore(Bouncers, nes2, mid);
  eq([h2.frame, h2.hash()], [300, hashes[299]]);
  for (const input of tapeInputs.slice(300)) h2.advance(input);
  eq(h2.hash(), hashes[599], 'restored run reaches the same final state');
  eq(
    Buffer.from(nes2.render()).toString('base64') === finalFrame,
    true,
    'and the same final frame',
  );
  eq(stateHash(nes2.snapshot()), stateHash(nes.snapshot()), 'and the same video/audio state');

  // present must not change game state.
  const before = h.hash();
  Bouncers.present(h.state, [{ type: 'bounce' }], new NesConsole(system));
  eq(h.hash(), before, 'present leaves state untouched');

  // A nondeterministic step is caught by the replay check.
  const Leaky = {
    ...Bouncers,
    step: (s, input) => ((s.rng ^= Math.random() < 0.5 ? 1 : 0), Bouncers.step(s, input)),
  };
  const leaky = new GameHarness(Leaky, new NesConsole(system), 1);
  const lh = [];
  for (const input of tapeInputs.slice(0, 200)) (leaky.advance(input), lh.push(leaky.hash()));
  eq(
    firstDivergence(lh, replayHashes(Leaky, leaky.tape)) > 0,
    true,
    'Math.random in step is detected',
  );

  throws(() => h.advance(-1), RangeError);
  throws(() => GameHarness.restore(Bouncers, nes2, { ...mid, inputs: [] }), RangeError);
  eq(firstDivergence(['a'], ['a', 'b']), 2);

  // Realtime driver: 60 Hz from wall-clock timestamps, with the 100 ms clamp.
  const rt = new GameHarness(Bouncers, new NesConsole(system), 9);
  const driver = new RealtimeDriver(rt, 1000 / 60, () => 0);
  eq(
    [driver.pump(1000), driver.pump(1051), driver.pump(2000)],
    [0, 3, 6],
    '60 Hz steps, 100 ms catch-up clamp',
  );
}

{
  const puts = [];
  const frame = new NesConsole(system).render();
  blitFrame(
    { putImageData: (img, x, y) => puts.push([img.w, img.h, img.d === frame, x, y]) },
    frame,
    (d, w, h) => ({ d, w, h }),
  );
  eq(puts, [[256, 240, true, 0, 0]], 'frame copied to the canvas context');
  throws(() => new NesConsole(system.slice(0, 10)), RangeError);
}

console.log(`PASS virtual hardware and harness (${checks} checks)`);
