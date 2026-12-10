// Synthetic tests for the NES nametable, VRAM queue, CHR RAM, palette RAM and sprite raster.
// All tiles, palettes and colors are made up for the test.
import assert from 'node:assert/strict';
import { NesNametableMemory } from '@rosie-engine/nes';
import {
  nametableBase,
  tileAddress,
  attributeAddress,
  attributeShift,
  attributePalette,
  mergeAttribute,
  metatileWrites,
  horizontalViews,
  streamIndices,
} from '@rosie-engine/nes';
import { NesVramQueue } from '@rosie-engine/nes';
import { NesChrRam, ChrStream, chrTilePixel } from '@rosie-engine/nes';
import { NesPaletteRam, PaletteCycler } from '@rosie-engine/nes';
import { rasterSpriteParts } from '@rosie-engine/nes';
import { syntheticChr, expectedPixel } from './chr-tile.mjs';

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};
const bytes = (w) => [w.address, ...w.bytes];

// Layout --------------------------------------------------------------------
eq([nametableBase(0), nametableBase(1), nametableBase(2)], [0x2000, 0x2400, 0x2000]);
eq(tileAddress(0x2400, 5, 3), 0x2400 + 3 * 32 + 5);
eq(attributeAddress(0x2000, 31, 29), 0x2000 + 960 + 7 * 8 + 7);
eq(
  [
    [0, 0],
    [2, 0],
    [0, 2],
    [3, 3],
  ].map(([x, y]) => attributeShift(x, y)),
  [0, 2, 4, 6],
);
eq(attributePalette(0b11_10_01_00, 2, 2), 3);
eq(attributePalette(0b11_10_01_00, 0, 2), 2);
eq(mergeAttribute(0xff, 2, 0, 0), 0xf3, 'clears only the top-right quadrant');
eq(mergeAttribute(0x00, 3, 3, 2), 0x80);

const tiles = Array.from({ length: 16 }, (_, i) => 100 + i);
const w = metatileWrites(0x2000, 2, 1, tiles, 0x5a);
eq(w.length, 5, 'attribute + 4 tile rows');
eq(bytes(w[0]), [0x2000 + 960 + 8 + 2, 0x5a]);
eq(bytes(w[1]), [0x2000 + 4 * 32 + 8, 100, 101, 102, 103]);
eq(bytes(w[4]), [0x2000 + 7 * 32 + 8, 112, 113, 114, 115]);
const bottom = metatileWrites(0x2400, 7, 7, tiles, 1);
eq(bottom.length, 3, 'row 7 keeps two tile rows on a 30-row table');
eq(bottom[2].address, 0x2400 + 29 * 32 + 28);
assert.throws(() => metatileWrites(0x2000, 8, 0, tiles, 0), RangeError);
assert.throws(() => metatileWrites(0x2000, 0, 0, tiles.slice(1), 0), RangeError);
checks += 2;

const has = (s) => s >= 0 && s <= 2;
eq(horizontalViews(256, 256, has), [{ screen: 1, x: 0, y: 0 }], 'aligned: one screen');
eq(
  horizontalViews(300, 256, has),
  [
    { screen: 1, x: -44, y: 0 },
    { screen: 2, x: 212, y: 0 },
  ],
  'unaligned: two screens',
);
eq(horizontalViews(600, 256, has), [{ screen: 2, x: -88, y: 0 }], 'no screen past the end');

const so = { unit: 4, ahead: 10, behind: 3, maxStep: 4 };
eq(streamIndices(0, 3, so), [], 'same unit');
eq(streamIndices(0, 12, so), [10, 11, 12], 'forward');
eq(streamIndices(12, 0, so), [0, -1, -2], 'backward, descending');
assert.throws(() => streamIndices(0, 20, so), RangeError);
checks++;

// VRAM queue ----------------------------------------------------------------
{
  const mem = new NesNametableMemory();
  mem.write({ address: 0x2000 + 960, bytes: Uint8Array.of(0xff) });
  const q = new NesVramQueue(4);
  eq(q.push({ address: 0x2001, bytes: Uint8Array.of(7, 8) }), true);
  eq(q.pushMasked({ address: 0x2000 + 960, mask: 0x0c, value: 0x04 }), true);
  eq(q.publish(mem, true), [], 'lag applies nothing');
  eq(q.size, 2, 'lag keeps the queue');
  const applied = q.publish(mem);
  eq(applied.map(bytes), [
    [0x2001, 7, 8],
    [0x2000 + 960, 0xf7],
  ]);
  eq([mem.pages[0][1], mem.pages[0][2], mem.pages[0][960]], [7, 8, 0xf7]);
  eq([q.size, q.revision], [0, 1]);
  eq(q.publish(mem), [], 'empty publish');
  eq(q.revision, 1, 'empty publish does not bump revision');

  // Order is observable: a masked write sees an earlier plain write in the same frame.
  q.push({ address: 0x2400 + 960, bytes: Uint8Array.of(0x30) });
  q.pushMasked({ address: 0x2400 + 960, mask: 0x03, value: 0x02 });
  eq(q.publish(mem).map(bytes)[1], [0x2400 + 960, 0x32]);

  eq(
    q.push(
      ...Array.from({ length: 4 }, (_, i) => ({ address: 0x2000 + i, bytes: Uint8Array.of(i) })),
    ),
    true,
  );
  eq(q.push({ address: 0x2010, bytes: Uint8Array.of(1) }), false, 'limit reached');
  eq(q.size, 4);
  q.clear();
  eq(
    q.pushMasked(...Array.from({ length: 5 }, () => ({ address: 0x2000, mask: 1, value: 1 }))),
    false,
    'all-or-nothing',
  );
  eq(q.size, 0);
}

// Metatile writes through the queue decode to the expected pixels -----------
{
  const chr = new Uint8Array(4096);
  chr.set(syntheticChr().slice(0, 16), 0);
  const mem = new NesNametableMemory();
  const q = new NesVramQueue();
  q.push(...metatileWrites(nametableBase(0), 0, 0, new Array(16).fill(0), 0b01));
  q.publish(mem);
  const px = NesNametableMemory.visibleIndices(mem.pages[0], chr);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const c = expectedPixel(x, y);
      eq(px[y * 256 + x], c ? 4 + c : 0, `bg pixel ${x},${y}`);
    }
}

// CHR RAM -------------------------------------------------------------------
{
  const chr = new NesChrRam(64);
  assert.throws(() => new NesChrRam(10), RangeError);
  chr.load(0, [1, 2, 3]);
  eq([...chr.bytes.slice(0, 3)], [1, 2, 3]);
  eq(chr.revision, 1);
  eq(chr.queue(16, [9, 9]), true);
  eq(chr.queue(32, [1]), false, 'one pending upload at a time');
  eq(chr.publish(true), false, 'lag keeps it pending');
  eq(chr.busy, true);
  eq(chr.publish(), true);
  eq([chr.bytes[16], chr.bytes[17], chr.busy, chr.uploads, chr.revision], [9, 9, false, 1, 2]);
  assert.throws(() => chr.queue(60, [1, 2, 3, 4, 5]), RangeError);
  checks += 2;

  const source = Array.from({ length: 40 }, (_, i) => i);
  const stream = new ChrStream(source, 16, 16);
  const first = stream.step(chr);
  eq([first.address, first.bytes.length, first.bytes[0]], [16, 16, 0]);
  eq(stream.step(chr), null, 'waits while the previous chunk is pending');
  chr.publish();
  eq(stream.step(chr).address, 32);
  chr.publish();
  const last = stream.step(chr);
  eq([last.address, last.bytes.length, last.bytes.at(-1)], [48, 8, 39], 'short final chunk');
  chr.publish();
  eq([stream.done, stream.position, stream.step(chr)], [true, 48, null]);
  eq(chr.bytes[16 + 39], 39);

  const pattern = syntheticChr();
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) eq(chrTilePixel(pattern, 0, x, y), expectedPixel(x, y));
}

// Palette RAM ---------------------------------------------------------------
{
  const initial = Array.from({ length: 32 }, (_, i) => i);
  const pal = new NesPaletteRam(initial);
  assert.throws(() => new NesPaletteRam([1, 2]), RangeError);
  checks++;
  eq(pal.backgroundColor(0), 16, 'backdrop reads the sprite universal entry');
  eq(pal.backgroundColor(5), 5);
  eq(pal.spriteColor(2, 3), 16 + 8 + 3);
  pal.shadow[5] = 0x7f;
  eq(pal.backgroundColor(5), 5, 'shadow is not visible before publish');
  eq(pal.publish(true), false);
  eq(pal.publish(), true);
  eq(pal.backgroundColor(5), 0x3f, 'values are masked to 6 bits');
  eq(pal.backgroundKey().split(',').length, 17);
  const system = Array.from({ length: 64 }, (_, i) => [i, i * 2, i * 3]);
  const out = new Uint8ClampedArray(8);
  pal.backgroundRGBA([0, 5], system, out);
  eq([...out], [16, 32, 48, 255, 63, 126, 189, 255]);

  const shadow = new Uint8Array(32);
  const cyc = new PaletteCycler(
    [
      [1, 1],
      [2, 2],
      [3, 3],
    ],
    2,
    4,
  );
  eq([cyc.wait(shadow), cyc.wait(shadow)], [false, false], 'delay frames');
  eq(cyc.variant, 0);
  eq(cyc.wait(shadow), true, 'advances after the delay');
  eq([cyc.index, cyc.variant, shadow[4], shadow[5]], [1, 2, 2, 2]);
  eq(cyc.wait(shadow, true), false, 'frozen');
  cyc.wait(shadow);
  cyc.wait(shadow);
  cyc.wait(shadow);
  eq([cyc.index, shadow[4]], [2, 3]);
  cyc.wait(shadow);
  cyc.wait(shadow);
  cyc.wait(shadow);
  eq(cyc.index, 0, 'wraps around');
  cyc.setEverywhere(shadow, 5, 9);
  eq([shadow[5], ...cyc.frames.map((f) => f[1])], [9, 9, 9, 9]);
  eq(new PaletteCycler([], 2).wait(shadow), false, 'no frames');
  eq(new PaletteCycler([[1]], 0).wait(shadow), false, 'delay 0 disables');
}

// Sprite raster -------------------------------------------------------------
{
  const chr = syntheticChr();
  const initial = new Array(32).fill(0);
  initial.splice(20, 4, 0, 10, 20, 30); // sprite palette 1
  const pal = new NesPaletteRam(initial);
  const system = Array.from({ length: 64 }, (_, i) => [i, 0, 0]);
  const out = new Uint8ClampedArray(16 * 8 * 4);
  rasterSpriteParts(
    [
      { tile: 0, attr: 1, dx: 0, dy: 0 },
      { tile: 0, attr: 1 | 64, dx: 8, dy: 0 },
    ],
    chr,
    pal,
    system,
    { ox: 0, oy: 0, width: 16, height: 8 },
    out,
  );
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 16; x++) {
      const c = x < 8 ? expectedPixel(x, y) : expectedPixel(7 - (x - 8), y);
      const p = (y * 16 + x) * 4;
      eq([out[p], out[p + 3]], c ? [c * 10, 255] : [0, 0], `sprite pixel ${x},${y}`);
    }
  // Earlier parts are drawn on top of later ones.
  const top = new Uint8ClampedArray(8 * 8 * 4);
  const solid = new Uint8Array(32).fill(0xff);
  rasterSpriteParts(
    [
      { tile: 0, attr: 1, dx: 0, dy: 0 },
      { tile: 1, attr: 1, dx: 0, dy: 0 },
    ],
    Uint8Array.from([...chr.slice(0, 16), ...solid.slice(0, 16)]),
    pal,
    system,
    { ox: 0, oy: 0, width: 8, height: 8 },
    top,
  );
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const c = expectedPixel(x, y);
      eq(top[(y * 8 + x) * 4], c ? c * 10 : 30, `overlap ${x},${y}`);
    }
  const clipped = new Uint8ClampedArray(4 * 4 * 4);
  rasterSpriteParts(
    [{ tile: 0, attr: 1, dx: -6, dy: 2 }],
    chr,
    pal,
    system,
    { ox: 0, oy: 0, width: 4, height: 4 },
    clipped,
  );
  eq(clipped.length, 64, 'clipped draw stays in bounds');
}

console.log(`PASS NES video modules (${checks} checks)`);
