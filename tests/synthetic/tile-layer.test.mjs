// 0.7.0: TileLayer, tile-coordinate access to the background.
import assert from 'node:assert/strict';
import { VirtualPpu, TileLayer, TILE_COLUMNS, TILE_ROWS, PpuRenderer } from '@rosie-engine/nes';
import { stateHash } from '@rosie-engine/core';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const throws = (f, m) => (assert.throws(f, RangeError, m), checks++);

eq([TILE_COLUMNS, TILE_ROWS], [64, 60]);

// ---- Addresses: the plane is nametables 0 1 / 2 3, and coordinates wrap ----
{
  const bg = new TileLayer(new VirtualPpu('four'));
  eq(
    [
      bg.addressOf(0, 0),
      bg.addressOf(31, 29),
      bg.addressOf(32, 0),
      bg.addressOf(0, 30),
      bg.addressOf(63, 59),
    ],
    [0x2000, 0x2000 + 29 * 32 + 31, 0x2400, 0x2800, 0x2c00 + 29 * 32 + 31],
  );
  eq(
    [bg.addressOf(64, 60), bg.addressOf(-1, -1), bg.addressOf(-64, 120)],
    [0x2000, bg.addressOf(63, 59), 0x2000],
  );
}

// ---- set / get, rows and columns across nametable boundaries ----
{
  const ppu = new VirtualPpu('four');
  const bg = new TileLayer(ppu);
  bg.set(5, 7, 0x42);
  eq([bg.get(5, 7), ppu.read(0x2000 + 7 * 32 + 5)], [0x42, 0x42]);

  bg.setRow(30, 2, [1, 2, 3, 4]); // crosses from nametable 0 into 1
  eq(
    [
      ppu.read(0x2000 + 64 + 30),
      ppu.read(0x2000 + 64 + 31),
      ppu.read(0x2400 + 64),
      ppu.read(0x2400 + 65),
    ],
    [1, 2, 3, 4],
  );
  bg.setRow(62, 0, [7, 8, 9]); // wraps around the plane
  eq([bg.get(62, 0), bg.get(63, 0), bg.get(0, 0)], [7, 8, 9]);

  bg.setColumn(3, 28, [5, 6, 7, 8]); // crosses from nametable 0 into 2
  eq([bg.get(3, 28), bg.get(3, 29), ppu.read(0x2800 + 3), ppu.read(0x2800 + 32 + 3)], [5, 6, 7, 8]);
  bg.setColumn(40, -1, [9, 10]); // row -1 is row 59
  eq([bg.get(40, 59), bg.get(40, 0)], [9, 10]);

  bg.fill(10, 10, 3, 2, 0x11);
  eq([bg.get(10, 10), bg.get(12, 11), bg.get(13, 11), bg.get(10, 12)], [0x11, 0x11, 0, 0]);
  bg.drawMap(20, 40, [[1, 2], [3], [4, 5, 6]]);
  eq(
    [bg.get(20, 40), bg.get(21, 40), bg.get(20, 41), bg.get(21, 41), bg.get(22, 42)],
    [1, 2, 3, 0, 6],
  );
  // Attribute bytes are not touched by tile writes, even at the end of a table.
  bg.fill(0, 0, 64, 60, 0xff);
  eq([ppu.read(0x2000 + 960), ppu.read(0x2c00 + 1023)], [0, 0]);
}

// ---- Mirroring: logical tables that share memory show each other's writes ----
{
  const v = new TileLayer(new VirtualPpu('vertical'));
  v.set(1, 1, 3);
  eq([v.get(1, 31), v.get(33, 1)], [3, 0], 'vertical: 0 and 2 share a page');
  const h = new TileLayer(new VirtualPpu('horizontal'));
  h.set(1, 1, 3);
  eq([h.get(33, 1), h.get(1, 31)], [3, 0], 'horizontal: 0 and 1 share a page');
}

// ---- Palettes ----
{
  const ppu = new VirtualPpu('four');
  const bg = new TileLayer(ppu);
  bg.setPalette(0, 0, 1);
  bg.setPalette(3, 1, 2); // top-right quadrant of the same 4x4 cell
  bg.setPalette(1, 2, 3); // bottom-left
  eq(ppu.read(0x2000 + 960), 1 | (2 << 2) | (3 << 4));
  eq(
    [bg.paletteAt(1, 1), bg.paletteAt(2, 0), bg.paletteAt(0, 3), bg.paletteAt(3, 3)],
    [1, 2, 3, 0],
  );
  // The last attribute row: its bottom half has no tiles and follows the top half.
  bg.setPalette(0, 28, 2);
  eq(ppu.read(0x2000 + 960 + 7 * 8), 2 | (2 << 4));
  // A whole table filled gives whole bytes, the same as writing 64 bytes directly.
  bg.fillPalette(32, 0, 32, 30, 2);
  eq(
    Array.from({ length: 64 }, (_, i) => ppu.read(0x2400 + 960 + i)),
    new Array(64).fill(0xaa),
  );
  // A rectangle off the quadrant grid touches every quadrant it overlaps, and only those.
  const p2 = new VirtualPpu('four');
  const b2 = new TileLayer(p2);
  b2.fillPalette(1, 1, 2, 2, 3);
  eq(
    [
      b2.paletteAt(0, 0),
      b2.paletteAt(2, 0),
      b2.paletteAt(0, 2),
      b2.paletteAt(2, 2),
      b2.paletteAt(4, 0),
    ],
    [3, 3, 3, 3, 0],
  );
  b2.fillPalette(62, 58, 4, 4, 1); // wraps into all four corners
  eq(
    [b2.paletteAt(63, 59), b2.paletteAt(0, 0), b2.paletteAt(63, 0), b2.paletteAt(0, 59)],
    [1, 1, 1, 1],
  );
  // Unchanged palettes do not write.
  const rev = p2.revisions.vram;
  b2.setPalette(0, 0, 1);
  eq(p2.revisions.vram, rev);
  // Palettes render: palette 1 colour 1 is palette RAM entry 5.
  const p3 = new VirtualPpu('four');
  const b3 = new TileLayer(p3);
  p3.write(16, 0xff); // tile 1, row 0: colour 1 on every pixel
  p3.write(0x3f05, 0x21);
  b3.set(0, 0, 1);
  b3.setPalette(0, 0, 1);
  const indices = new Uint8Array(256 * 240);
  const system = Array.from({ length: 64 }, () => [0, 0, 0]);
  new PpuRenderer().render(p3, system, new Uint8ClampedArray(256 * 240 * 4), { indices });
  eq(
    [indices[0], indices[8]],
    [0x21, p3.read(0x3f00)],
    'tile 0,0 uses palette 1; its neighbour the backdrop',
  );
}

// ---- Same bytes as direct writes, so snapshots and hashes cannot tell the difference ----
{
  const direct = new VirtualPpu('four');
  direct.write(0x2000 + 5 * 32, [1, 2, 3]);
  direct.write(0x2400 + 960, new Array(64).fill(0x55));
  const layered = new VirtualPpu('four');
  const bg = new TileLayer(layered);
  bg.setRow(0, 5, [1, 2, 3]);
  bg.fillPalette(32, 0, 32, 30, 1);
  eq(stateHash(layered.snapshot()), stateHash(direct.snapshot()));
}

// ---- Invalid values are refused before anything is written ----
{
  const ppu = new VirtualPpu('four');
  const bg = new TileLayer(ppu);
  throws(() => bg.set(0, 0, 256));
  throws(() => bg.setRow(0, 0, [1, -1]));
  eq(bg.get(0, 0), 0, 'nothing written by a refused row');
  throws(() => bg.setPalette(0, 0, 4));
  throws(() => bg.fill(0, 0, -1, 1, 0));
  throws(() => bg.fillPalette(0, 0, 1, 1.5, 0));
}

console.log(`PASS tile layer (${checks} checks)`);
