// 0.5.0: PPU debug views.
import assert from 'node:assert/strict';
import {
  VirtualPpu,
  PLANE_WIDTH,
  PLANE_HEIGHT,
  drawNametables,
  drawPatternTable,
  paletteColors,
  scrollSegments,
  spriteBoxes,
  spritesPerLine,
} from '@rosie-engine/nes';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const system = Array.from({ length: 64 }, (_, i) => [i, 2 * i, 200]);
const px = (buf, w, x, y) => Array.from(buf.slice((y * w + x) * 4, (y * w + x) * 4 + 4));

const ppu = new VirtualPpu('four');
// Tile 1: left column colour 1, the rest colour 3; tile 0 stays empty (colour 0).
for (let r = 0; r < 8; r++) {
  ppu.chr[16 + r] = 0xff;
  ppu.chr[16 + r + 8] = 0x7f;
}
ppu.write(0x3f00, [0x0f, 0x01, 0x02, 0x03, 0x0f, 0x11, 0x12, 0x13]);
ppu.write(0x3f11, [0x21, 0x22, 0x23]);
// Nametable n gets tile 1 at tile (n, n); in nametable 3 the lower-right 16x16 quadrant
// of the first attribute block (where tile (3,3) is) uses palette 1.
for (let n = 0; n < 4; n++) ppu.write(0x2000 + n * 1024 + n * 32 + n, 1);
ppu.write(0x2000 + 3 * 1024 + 960, 0b01 << 6);

const plane = drawNametables(ppu, system);
eq(plane.length, PLANE_WIDTH * PLANE_HEIGHT * 4);
eq(px(plane, PLANE_WIDTH, 0, 0), [1, 2, 200, 255], 'NT0 tile (0,0), left pixel: colour 1');
eq(px(plane, PLANE_WIDTH, 1, 0), [3, 6, 200, 255], 'colour 3');
eq(px(plane, PLANE_WIDTH, 256 + 8, 8), [1, 2, 200, 255], 'NT1 at (256, 0) + tile (1,1)');
eq(px(plane, PLANE_WIDTH, 16, 240 + 16), [1, 2, 200, 255], 'NT2 below');
eq(px(plane, PLANE_WIDTH, 256 + 25, 240 + 24), [0x13, 38, 200, 255], 'NT3 uses palette 1');
eq(px(plane, PLANE_WIDTH, 100, 100), [0x0f, 30, 200, 255], 'empty tile shows the backdrop');

const sheet = drawPatternTable(ppu, 0, 4, system);
eq(
  px(sheet, 128, 0, 0),
  [0x0f, 30, 200, 255],
  'empty tile 0: sprite palette entry 0 shows the backdrop',
);
eq(px(sheet, 128, 8, 0), [0x21, 66, 200, 255], 'tile 1 left column: colour 1 of sprite palette 0');
eq(px(sheet, 128, 9, 7), [0x23, 70, 200, 255], 'tile 1 in sprite palette 0 (cells 16-19)');
assert.throws(() => drawPatternTable(ppu, 0, 8, system), RangeError);
checks++;
const colors = paletteColors(ppu, system);
eq([colors.length, colors[1], colors[17]], [32, [1, 2, 200], [0x21, 66, 200]]);

ppu.setScroll(10, 470);
ppu.setScrollSplits([{ line: 16, x: 0, y: 240 }]);
eq(scrollSegments(ppu), [
  { line: 0, end: 16, x: 10, y: 470 },
  { line: 16, end: 240, x: 0, y: 256 },
]);

const oam = new Array(256).fill(0xff);
oam.splice(0, 12, 10, 5, 0, 20, 10, 6, 0, 30, 239, 7, 0, 0);
ppu.setOamBytes(oam);
for (let i = 0; i < 7; i++) ppu.oam.set([12, 1, 0, 40 + i * 8], 12 + i * 4);
const boxes = spriteBoxes(ppu);
eq(boxes.length, 9, 'the entry at y 239 is off screen');
eq(boxes[0], { index: 0, x: 20, y: 11, width: 8, height: 8, tile: 5, attributes: 0 });
const lines = spritesPerLine(ppu);
eq(
  [lines[10], lines[11], lines[13], lines[19], lines[21]],
  [0, 2, 9, 7, 0],
  'nine sprites on line 13; seven once the first two end',
);

console.log(`PASS ppu debug views (${checks} checks)`);
