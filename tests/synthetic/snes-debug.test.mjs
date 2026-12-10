// 0.14.0: SNES debug views and golden observation. Synthetic tiles and colors only.
import assert from 'node:assert/strict';
import {
  SnesConsole,
  VirtualSnesPpu,
  encodeTile,
  mapEntry,
  rgb15,
  rgb24,
  mode7Words,
  snesPaletteColors,
  drawSnesCgram,
  drawSnesTiles,
  drawSnesBgMap,
  snesSpriteBoxes,
  snesSpritesPerLine,
  observeSnesConsole,
} from '@rosie-engine/snes';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const pixel = (view, x, y) => [
  ...view.data.slice((y * view.width + x) * 4, (y * view.width + x) * 4 + 3),
];
const RED = rgb15(255, 0, 0),
  GREEN = rgb15(0, 255, 0),
  BLUE = rgb15(0, 0, 255);

// ---- CGRAM ----
{
  const ppu = new VirtualSnesPpu();
  ppu.writeCgram(0, [BLUE]);
  ppu.writeCgram(17, [RED]);
  eq(snesPaletteColors(ppu)[17], [255, 0, 0]);
  const v = drawSnesCgram(ppu);
  eq([v.width, v.height], [128, 128]);
  eq(pixel(v, 1 * 8 + 3, 1 * 8 + 3), [255, 0, 0], 'entry 17 at column 1 row 1');
  eq(pixel(v, 0, 0), [0, 0, 255]);
  eq(drawSnesCgram(ppu, 2).width, 32);
  assert.throws(() => drawSnesCgram(ppu, 0), RangeError);
}

// ---- tile sheet ----
{
  const ppu = new VirtualSnesPpu();
  ppu.writeCgram(0, [BLUE]);
  ppu.writeCgram(32 + 5, [GREEN]);
  const tile = Array.from({ length: 64 }, (_, i) => (i === 9 ? 5 : 0)); // pixel (1, 1)
  ppu.writeVram(0x1000 + 16 * 3, encodeTile(tile, 4)); // tile 3 at 4bpp
  const v = drawSnesTiles(ppu, 0x1000, { bpp: 4, palette: 32, columns: 2, count: 4 });
  eq([v.width, v.height], [16, 16]);
  eq(pixel(v, 8 + 1, 8 + 1), [0, 255, 0], 'tile 3 in row 1, column 1, palette 32');
  eq(pixel(v, 0, 0), [0, 0, 255], 'color 0 shows the backdrop');
  eq(drawSnesTiles(ppu, 0, { bpp: 2, count: 3 }).height, 8, 'one row of 16');
  assert.throws(() => drawSnesTiles(ppu, 0, { bpp: 3 }), RangeError);
  checks++;
}

// ---- BG maps ----
{
  const ppu = new VirtualSnesPpu();
  ppu.mode = 1;
  ppu.bg[0].tilemap = 0x400;
  ppu.bg[0].chars = 0x2000;
  ppu.bg[0].mapSize = 1; // 64x32
  ppu.writeCgram(0, [BLUE]);
  ppu.writeCgram(2 * 16 + 1, [RED]);
  ppu.writeVram(0x2000 + 16, encodeTile(new Array(64).fill(1), 4)); // tile 1 solid
  ppu.setMapEntry(0, 40, 3, mapEntry(1, { palette: 2 }));
  const v = drawSnesBgMap(ppu, 0);
  eq([v.width, v.height], [512, 256]);
  eq(pixel(v, 40 * 8 + 4, 3 * 8 + 4), [255, 0, 0], 'entry in the second screen, palette 2');
  eq(pixel(v, 0, 0), [0, 0, 255]);
  assert.throws(() => drawSnesBgMap(ppu, 3), /no BG4/);
  checks++;

  // Mode 0: each BG has its own 32 colors.
  ppu.mode = 0;
  ppu.bg[2].tilemap = 0x800;
  ppu.bg[2].chars = 0x3000;
  ppu.writeCgram(64 + 4 + 3, [GREEN]);
  ppu.writeVram(0x3000 + 8 * 2, encodeTile(new Array(64).fill(3), 2));
  ppu.setMapEntry(2, 1, 0, mapEntry(2, { palette: 1 }));
  eq(pixel(drawSnesBgMap(ppu, 2), 9, 1), [0, 255, 0], 'mode 0 BG3 palette base 64');

  // 16x16 tiles with a horizontal flip: the right half shows tile n.
  ppu.mode = 1;
  ppu.bg[1].tilemap = 0xc00;
  ppu.bg[1].chars = 0x4000;
  ppu.bg[1].bigTiles = true;
  ppu.writeCgram(1, [RED]);
  ppu.writeCgram(2, [GREEN]);
  ppu.writeVram(0x4000 + 16 * 4, encodeTile(new Array(64).fill(1), 4));
  ppu.writeVram(0x4000 + 16 * 5, encodeTile(new Array(64).fill(2), 4));
  ppu.setMapEntry(1, 0, 0, mapEntry(4, { hflip: true }));
  const big = drawSnesBgMap(ppu, 1);
  eq(
    [pixel(big, 2, 2), pixel(big, 12, 2)],
    [
      [0, 255, 0],
      [255, 0, 0],
    ],
    'flipped 16x16',
  );

  // Mode 7: the 1024x1024 plane.
  const m7 = new VirtualSnesPpu();
  m7.mode = 7;
  const map = new Array(128 * 128).fill(0);
  map[2 * 128 + 5] = 1;
  const pixels = [...new Array(64).fill(0), ...new Array(64).fill(9)];
  m7.writeVram(0, mode7Words(map, pixels));
  m7.writeCgram(9, [RED]);
  const plane = drawSnesBgMap(m7, 0);
  eq([plane.width, pixel(plane, 5 * 8 + 1, 2 * 8 + 1)], [1024, [255, 0, 0]], 'mode 7 plane');
}

// ---- sprites ----
{
  const ppu = new VirtualSnesPpu();
  ppu.obj.size = 0; // 8 / 16
  ppu.setSprites([
    { x: 10, y: 20, tile: 7, palette: 3, priority: 1 },
    { x: -20, y: 20, tile: 1 }, // off the left edge
    { x: 100, y: 250, tile: 2, large: true }, // wraps in from the top
    ...Array.from({ length: 33 }, () => ({ x: 50, y: 100, tile: 0 })),
  ]);
  const boxes = snesSpriteBoxes(ppu);
  eq(boxes[0], { index: 0, x: 10, y: 20, size: 8, tile: 7, palette: 3, priority: 1 });
  eq(boxes[1], { index: 2, x: 100, y: -6, size: 16, tile: 2, palette: 0, priority: 2 });
  eq(boxes.length, 2 + 33, 'hidden sprites are left out');
  const lines = snesSpritesPerLine(ppu);
  eq([lines[20], lines[5], lines[10], lines[100], lines[108]], [1, 1, 0, 33, 0]);
  ok(lines[100] > 32, 'over the hardware limit');
}

// ---- golden observation ----
{
  const c = new SnesConsole();
  c.ppu.writeCgram(0, [RED]);
  const a = observeSnesConsole(c, ['hit']);
  ok(/^[0-9a-f]{8}\|hit\|-\|-$/.test(a), a);
  c.audio.playMusic('field');
  c.audio.playSfx({ id: 'jump', priority: 1, frames: 4 });
  ok(observeSnesConsole(c, []).endsWith('|fieldtrue|jump'));
  c.ppu.writeCgram(0, [BLUE]);
  ok(observeSnesConsole(c, ['hit']).split('|')[0] !== a.split('|')[0], 'picture changes the hash');
  eq(rgb24(c.ppu.cgram[0]), [0, 0, 255]);
}

console.log(`PASS snes debug (${checks} checks)`);
