import assert from 'node:assert/strict';
import { FixedFrameClock } from '@rosie-engine/core';
import { NesChrTileAtlas } from '@rosie-engine/nes';
import { syntheticChr, expectedPixel } from './chr-tile.mjs';
for (const debit of [false, true]) {
  const clock = new FixedFrameClock(10, debit);
  let calls = 0;
  clock.advance(100, () => calls++);
  clock.advance(109, () => calls++);
  assert.equal(calls, 0);
  clock.advance(110, () => calls++);
  assert.equal(calls, 1);
  clock.advance(1000, () => calls++);
  assert.equal(calls, 11); // 100 ms clamp
}
const chr = syntheticChr(),
  atlas = new NesChrTileAtlas();
atlas.prepare(chr, 0);
for (const attr of [0, 64, 128, 192])
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++)
      assert.equal(
        atlas.pixel(0, x, y, attr),
        expectedPixel(attr & 64 ? 7 - x : x, attr & 128 ? 7 - y : y),
      );
assert.equal(atlas.decodedTiles, 1);
atlas.prepare(chr, 0);
assert.equal(atlas.generation(0), 1);
chr[0] = 0;
atlas.prepare(chr, 0);
assert.equal(atlas.generation(0), 2);
assert.equal(atlas.pixel(0, 0, 0, 0), 0);
console.log('PASS isolated clock and 256 flipped CHR pixel assertions');

// Run the other library modules with entirely synthetic data and a minimal Canvas adapter.
const { SlotPool, visitSlotRange } = await import('@rosie-engine/core');
const { heldWithAliases } = await import('@rosie-engine/core');
const { NesOamBuffer } = await import('@rosie-engine/nes');
const { NesNametableMemory } = await import('@rosie-engine/nes');
const { spritePatternPixel } = await import('@rosie-engine/nes');
const { SheetRenderer } = await import('@rosie-engine/nes');
const pool = new SlotPool(4, (slot, owner) => owner === 'a' || owner === 'b');
assert.throws(() => pool.claim(4, 'a', {}));
assert.equal(pool.allocateRange('a', 1, 3, 0), 3);
assert.equal(pool.claim(1, 'b', 2), true);
assert.equal(pool.claim(1, 'a', 3), false);
assert.equal(pool.claim(1, 'a', 3, 'b'), true);
const visits = [];
pool.visit(0, 3, (r) => {
  visits.push(r.value);
  if (r.slot === 1) pool.claim(2, 'a', 4);
});
assert.deepEqual(visits, [3, 4, 1]);
pool.retain('a', [4]);
assert.equal(pool.size, 1);
const range = [];
visitSlotRange(4, 3, 0, (n) => {
  range.push(n);
});
assert.deepEqual(range, [3, 2, 1, 0]);
// Legacy rule kept for existing code: the low-level visitor still stops on false.
const stopped = [];
visitSlotRange(4, 0, 3, (n) => (stopped.push(n), n !== 1));
assert.deepEqual(stopped, [0, 1]);
assert.equal(heldWithAliases(new Set(['KeyX']), 'action', { KeyX: 'action' }), true);
assert.equal(heldWithAliases(new Set(['KeyY']), 'action', { KeyX: 'action' }), false);
const pattern = syntheticChr();
for (const a of [0, 64, 128, 192])
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++)
      assert.equal(
        spritePatternPixel(pattern, 0, x, y, a),
        expectedPixel(a & 64 ? 7 - x : x, a & 128 ? 7 - y : y),
      );
const nt = new NesNametableMemory();
nt.write({ address: 0x2000 + 960, bytes: Uint8Array.of(3) });
nt.write({ address: 0x2400 + 7, bytes: Uint8Array.of(9) });
assert.equal(nt.pages[1][7], 9);
const bg = NesNametableMemory.visibleIndices(nt.pages[0], pattern);
assert.equal(bg[0], 13);
assert.equal(bg[7], 14);
assert.equal(bg[1], 0);
const e = { x: 4, y: 0, tile: 0, attr: 0, slot: 0 };
const dma = new NesOamBuffer();
dma.queue([e]);
assert.equal(dma.publish(true), false);
assert.equal(dma.entries.length, 0);
assert.equal(dma.publish(false), true);
assert.deepEqual([...dma.bytes().slice(0, 8)], [0, 0, 0, 4, 248, 248, 248, 248]);
const pixelData = new Uint8ClampedArray(8 * 8 * 4);
for (let y = 0; y < 8; y++)
  for (let x = 0; x < 8; x++) {
    const p = (y * 8 + x) * 4;
    pixelData[p] = expectedPixel(x, y);
    pixelData[p + 3] = pixelData[p] ? 255 : 0;
  }
globalThis.Image = class {
  set src(value) {
    assert.equal(value, 'synthetic:sheet');
    this.onload();
  }
};
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas');
    return {
      getContext() {
        return {
          drawImage() {},
          getImageData() {
            return { data: pixelData };
          },
        };
      },
    };
  },
};
const renderer = new SheetRenderer();
await renderer.prepare(
  [
    {
      name: 'synthetic',
      stage: 27,
      size: [8, 8],
      uri: 'synthetic:sheet',
      guards: { 0: Buffer.from(pattern.slice(0, 16)).toString('hex') },
      frames: [{ rect: [0, 0, 8, 8], parts: [{ tile: 0, attr: 0, dx: 0, dy: 0 }] }],
    },
  ],
  27,
);
const graphics = { chr: pattern, spriteRGB: (attr, index) => [attr * 50, index * 60, 17] };
const out = new Uint8ClampedArray(256 * 240 * 4),
  empty = new Uint8Array(256 * 240);
renderer.objects(dma.entries, graphics, empty, out);
assert.deepEqual([...out.slice((256 + 4) * 4, (256 + 5) * 4)], [0, 60, 17, 255]);
assert.equal(renderer.stats().loaded, 1);
assert.equal(renderer.stats().hits, 1);
assert.equal(renderer.stats().usedRows.synthetic, 8);
empty[256 + 4] = 1;
renderer.objects([{ ...e, attr: 32 }], graphics, empty, out);
assert.equal(out[(256 + 4) * 4 + 3], 0);
renderer.objects(
  Array.from({ length: 9 }, (_, i) => ({ ...e, x: i * 12, slot: i })),
  graphics,
  empty,
  out,
);
assert.equal(out[(256 + 96) * 4 + 3], 0);
pattern[0] = 0;
renderer.objects([e], graphics, empty, out);
assert.equal(out[(256 + 4) * 4 + 3], 0);
assert.ok(renderer.stats().misses > 0);
assert.equal(renderer.backgroundReader(pattern)(0, 0, 0), 0);
const parts = new Uint8ClampedArray(8 * 8 * 4);
renderer.parts([{ tile: 0, attr: 0, dx: 0, dy: 0 }], graphics, 0, 0, 8, 8, parts);
assert.deepEqual([...parts.slice(28, 32)], [0, 120, 17, 255]);
renderer.dispose();
console.log('PASS all independent Engine and NES modules');
