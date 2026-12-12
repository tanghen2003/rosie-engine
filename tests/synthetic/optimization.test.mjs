// Synthetic tests for the optimization step: tile-dependent cache, LRU, image cache,
// byte guard checks (equivalence with the previous hex comparison), buffer reuse, cycle budget.
import assert from 'node:assert/strict';
import { NesChrTileAtlas, TileDependentCache } from '@rosie-engine/nes';
import {
  DirectSheetBank,
  directTileHex,
  loadDirectSheetImage,
  clearDirectImageCache,
  setDirectImageCacheLimit,
} from '@rosie-engine/nes';
import { NesNametableMemory } from '@rosie-engine/nes';
import { LruCache, STOP_VISIT } from '@rosie-engine/core';
import { CycleBudget, estimateWorkload } from '@rosie-engine/core';
import { NES_NTSC_CPU_CYCLES_PER_FRAME } from '@rosie-engine/nes';

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};

// Tile-dependent cache ---------------------------------------------------------
{
  const chr = new Uint8Array(4096);
  const atlas = new NesChrTileAtlas();
  eq(atlas.sync(chr).length, 256, 'first sync decodes every tile');
  eq(atlas.sync(chr), [], 'no change, nothing reported');
  const cache = new TileDependentCache(atlas, 2);
  cache.set('a', [1, 2, 2], 'A');
  cache.set('b', [3], 'B');
  eq([cache.get('a'), cache.get('b')], ['A', 'B']);
  chr[3 * 16] = 0xff;
  eq(atlas.sync(chr), [3]);
  eq([cache.get('a'), cache.get('b')], ['A', undefined], 'only the entry using tile 3 is invalid');
  eq(cache.size, 1, 'invalid entry dropped');
  cache.set('c', [4], 'C');
  cache.set('d', [5], 'D');
  eq([cache.get('a'), cache.size], [undefined, 2], 'least recently used evicted at the limit');
  eq([cache.hits, cache.misses], [3, 2]);
  cache.clear();
  eq(cache.size, 0);
}

// LRU ------------------------------------------------------------------------------
{
  const evicted = [];
  const lru = new LruCache(2, (k, v) => evicted.push([k, v]));
  lru.set('x', 1);
  lru.set('y', 2);
  eq(lru.get('x'), 1);
  lru.set('z', 3);
  eq([lru.keys(), evicted], [['x', 'z'], [['y', 2]]], 'get refreshes recency');
  lru.set('x', 10);
  eq(lru.keys(), ['z', 'x'], 'set refreshes recency');
  lru.resize(1);
  eq([lru.keys(), evicted.at(-1), lru.capacity], [['x'], ['z', 3], 1]);
  eq([lru.has('x'), lru.delete('x'), lru.size, lru.get('nope')], [true, true, 0, undefined]);
  assert.throws(() => new LruCache(0), RangeError);
  assert.throws(() => lru.resize(1.5), RangeError);
  checks += 2;
}

// Image cache: shared, bounded, failures evicted ------------------------------------
{
  clearDirectImageCache();
  const calls = [];
  const loader = (uri) => {
    calls.push(uri);
    return uri.startsWith('bad') ? Promise.reject(new Error(uri)) : Promise.resolve({ uri });
  };
  const a1 = loadDirectSheetImage('a', loader);
  const a2 = loadDirectSheetImage('a', loader);
  eq([a1 === a2, calls], [true, ['a']], 'same URI shares one request');
  await assert.rejects(loadDirectSheetImage('bad', loader));
  loadDirectSheetImage('bad', loader).catch(() => {});
  eq(calls.filter((c) => c === 'bad').length, 2, 'failed request is retried');
  await Promise.resolve();
  setDirectImageCacheLimit(2);
  loadDirectSheetImage('b', loader);
  loadDirectSheetImage('c', loader);
  loadDirectSheetImage('a', loader);
  eq(calls.filter((c) => c === 'a').length, 2, 'evicted image is fetched again');
  setDirectImageCacheLimit(64);
  clearDirectImageCache();
  checks++;
}

// Byte guards match exactly when the previous hex comparison matched ----------------
{
  const fakeCanvas = () => ({
    width: 0,
    height: 0,
    getContext: () => ({
      drawImage() {},
      getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(7) }),
    }),
  });
  let seed = 7;
  const rand = (n) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  const parts = [
    { tile: 1, attr: 0, dx: 0, dy: 0 },
    { tile: 2, attr: 0, dx: 8, dy: 0 },
  ];
  const oam = [
    { x: 40, y: 50, tile: 1, attr: 0, slot: 0 },
    { x: 48, y: 50, tile: 2, attr: 0, slot: 0 },
  ];
  const oddGuards = [
    '',
    'AB'.repeat(16),
    '0'.repeat(31),
    '0'.repeat(33),
    'zz'.repeat(16),
    undefined,
  ];
  for (let trial = 0; trial < 300; trial++) {
    const chr = Array.from({ length: 4096 }, () => rand(4));
    if (trial % 5 === 0) chr[16 + rand(16)] = [256, -1, 1.5, undefined][rand(4)];
    const guards = { 1: directTileHex(chr, 1), 2: directTileHex(chr, 2) };
    if (trial % 3 === 0)
      guards[2] = directTileHex(
        chr.map((v, i) => (i === 32 ? v ^ 1 : v)),
        2,
      );
    if (trial % 7 === 0) guards[1] = oddGuards[rand(oddGuards.length)];
    const previous = [1, 2].every((t) => directTileHex(chr, t) === guards[t]);
    const bank = new DirectSheetBank(fakeCanvas);
    bank.add(
      {
        name: 's',
        stage: 0,
        size: [16, 8],
        uri: '',
        guards,
        frames: [{ rect: [0, 0, 16, 8], parts }],
      },
      {},
    );
    eq(!!bank.frame(oam, chr), previous, `guard equivalence trial ${trial}`);
  }
}

// Background guard scan --------------------------------------------------------------
{
  const chr = Uint8Array.from({ length: 4096 }, (_, i) => (i * 7) & 255);
  const guards = Object.fromEntries(
    Array.from({ length: 256 }, (_, t) => [t, directTileHex(chr, t)]),
  );
  const canvas = () => ({
    width: 0,
    height: 0,
    getContext: () => ({
      drawImage() {},
      getImageData: (x, y, w, h) => ({
        data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => (i >> 2) & 3),
      }),
    }),
  });
  const bank = new DirectSheetBank(canvas);
  bank.add(
    { name: 'bg', stage: 0, size: [128, 128], uri: '', guards, background: true, frames: [] },
    {},
  );
  const reader = bank.backgroundReader(chr);
  eq([bank.stats().bgHits, reader(0, 1, 0)], [1, 1], 'sheet used when every tile matches');
  const changed = Uint8Array.from(chr);
  changed[4095] ^= 1;
  bank.backgroundReader(changed);
  eq(bank.stats().bgHits, 1, 'one changed byte falls back to live CHR');
  bank.backgroundReader(chr.slice(0, 2048));
  eq(bank.stats().bgHits, 1, 'short CHR never matches');
}

// visibleIndices writes into a supplied buffer ---------------------------------------
{
  const page = Uint8Array.from({ length: 1024 }, (_, i) => i & 255);
  const chr = Uint8Array.from({ length: 4096 }, (_, i) => (i * 13) & 255);
  const fresh = NesNametableMemory.visibleIndices(page, chr);
  const reused = new Uint8Array(256 * 240).fill(99);
  eq(NesNametableMemory.visibleIndices(page, chr, undefined, reused) === reused, true);
  eq(Buffer.compare(fresh, reused), 0, 'same pixels into a reused buffer');
}

// Cycle budget ------------------------------------------------------------------------
{
  const b = new CycleBudget(100.5, 10);
  eq(b.shouldLag(80), false, 'fits in one frame');
  eq(b.pendingCycles, null);
  eq(b.shouldLag(250), true, 'frame 2: 101 granted (carried half cycle), 10 reserved');
  eq(b.pendingCycles, 159);
  eq(b.shouldLag(9999), true, 'pending work ignores the new estimate; frame 3 grants 100');
  eq(b.pendingCycles, 69);
  eq([b.shouldLag(0), b.lagCount], [false, 2]);
  b.reset();
  eq([b.lagCount, b.pendingCycles], [0, null]);
  assert.throws(() => b.shouldLag(1.5), RangeError);
  assert.throws(() => new CycleBudget(0), RangeError);
  assert.throws(() => new CycleBudget(100, 100), RangeError);
  checks += 3;
  // Fractional frames accumulate: two frames of 0.5 extra add one cycle.
  const half = new CycleBudget(10.5);
  eq([half.shouldLag(10), half.shouldLag(11)], [false, false]);
  eq(half.shouldLag(11), true);
  eq(NES_NTSC_CPU_CYCLES_PER_FRAME, 29780.5);
  const weights = { base: 100, items: 10, moving: 5 };
  eq(estimateWorkload(weights, { items: 3, moving: true }), 135);
  eq(estimateWorkload(weights, { items: 0, moving: false }), 100);
  // Snapshot and restore: a restored budget continues exactly like the original, and the
  // snapshot is plain data.
  const a = new CycleBudget(100.5, 10);
  a.shouldLag(250);
  const snap = JSON.parse(JSON.stringify(a.snapshot()));
  eq(snap, { remaining: 160, fractionalPhase: 0.5, lags: 1 });
  const c = new CycleBudget(100.5, 10);
  c.restore(snap);
  for (const w of [0, 0, 300, 5, 5])
    eq(
      [c.shouldLag(w), c.pendingCycles, c.lagCount],
      [a.shouldLag(w), a.pendingCycles, a.lagCount],
    );
  eq(c.snapshot(), a.snapshot());
  for (const bad of [
    { remaining: -1, fractionalPhase: 0, lags: 0 },
    { remaining: 1.5, fractionalPhase: 0, lags: 0 },
    { remaining: null, fractionalPhase: 1, lags: 0 },
    { remaining: null, fractionalPhase: 0, lags: -2 },
  ])
    assert.throws(() => c.restore(bad), RangeError);
  checks += 4;
}

console.log(`PASS optimization modules (${checks} checks)`);

// SlotPool (coverage of the generic pool from step 1) --------------------------------
{
  const { SlotPool } = await import('@rosie-engine/core');
  const pool = new SlotPool(6, (slot, owner) => owner !== 'hud' || slot === 0);
  let n = 0;
  const ok = (v, msg) => {
    assert.deepEqual(v[0], v[1], msg);
    n++;
  };
  ok([pool.allocateRange('a', 'x', 1, 5), 1], 'forward allocation');
  ok([pool.allocateRange('a', 'y', 5, 1), 5], 'backward allocation');
  ok([pool.claim(2, 'b', 'z'), true]);
  ok([pool.claim(2, 'a', 'w'), false], 'other owner refused');
  ok([pool.claim(2, 'a', 'w', 'b'), true], 'replace named owner');
  ok([
    [pool.size, pool.slotOf('a', 'w'), pool.slotOf('a', 'none')],
    [3, 2, -1],
  ]);
  ok([pool.get(2, 'b'), undefined]);
  ok([pool.get(2)?.value, 'w']);
  assert.throws(() => pool.claim(1, 'hud', 1), /not allowed for owner/);
  assert.throws(() => pool.claim(9, 'a', 1), /not allowed for owner/);
  assert.throws(() => pool.allocateRange('a', 1, 0, 6), RangeError);
  assert.throws(() => new SlotPool(0, () => true), RangeError);
  const seen = [];
  pool.visit(5, 0, (r) => {
    seen.push(r.slot);
  });
  ok([seen, [5, 2, 1]], 'visit in caller order, skipping empty slots');
  const owned = [];
  pool.visitOwner('a', 0, 5, (r) => {
    owned.push(r.value);
    if (r.value === 'w') return STOP_VISIT;
    return false; // false continues: only STOP_VISIT stops
  });
  ok([owned, ['x', 'w']], 'STOP_VISIT stops; false does not');
  pool.retain('a', ['x']);
  ok([pool.entries('a').map((r) => r.value), ['x']]);
  ok([pool.release(1, 'b'), false]);
  pool.clearOwner('a');
  ok([pool.size, 0]);
  pool.allocateRange('a', 1, 0, 5);
  pool.clear();
  for (let i = 0; i < 6; i++) pool.claim(i, 'a', i);
  ok([pool.allocateRange('a', 9, 0, 5), -1], 'full range');
  console.log(`PASS SlotPool (${n + 4} checks)`);
}
