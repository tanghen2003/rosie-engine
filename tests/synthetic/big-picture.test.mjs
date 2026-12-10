// Synthetic tests for pictures up to 640x360 on both consoles: picture height, the NES
// 1024x480 plane with eight nametables, the SNES 128x64 tilemap, sprite X/Y extra bits,
// snapshots, debug views and pictureSizeFor. Tiles and colors are made up for the test.
import assert from 'node:assert/strict';
import {
  VirtualPpu,
  PpuRenderer,
  NesConsole,
  TileLayer,
  blitFrame,
  drawNametables,
  spritesPerLine,
  scrollSegments,
  SheetRenderer,
  PPU_MIN_HEIGHT,
  PPU_MAX_HEIGHT,
  WIDE_PLANE_FROM,
} from '@rosie-engine/nes';
import {
  SnesConsole,
  VirtualSnesPpu,
  SNES_MIN_HEIGHT,
  SNES_MAX_HEIGHT,
  LAYER,
  encodeTile,
  mapEntry,
  mapEntries,
  rgb15,
  mode7Words,
  mode7Perspective,
} from '@rosie-engine/snes';
import { pictureSizeFor } from '@rosie-engine/web';

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};
const throws = (fn, msg) => {
  assert.throws(fn, RangeError, msg);
  checks++;
};
const system = Array.from({ length: 64 }, (_, i) => [i, 0, 0]);

// ---- NES ---------------------------------------------------------------------------
eq([PPU_MIN_HEIGHT, PPU_MAX_HEIGHT, WIDE_PLANE_FROM], [240, 360, 433]);
for (const h of [239, 361, 300.5])
  throws(() => new VirtualPpu('vertical', { height: h }), `height ${h} refused`);
{
  const a = new VirtualPpu('vertical', { width: 432 }),
    b = new VirtualPpu('vertical', { width: 433, height: 300 });
  eq([a.planeWidth, a.vram.length, a.tables, a.tall], [512, 4096, 4, false]);
  eq([b.planeWidth, b.vram.length, b.tables, b.tall, b.height], [1024, 8192, 8, true, 300]);
}

// Tile 1: solid color 1 (background). Tile 2: solid color 3 (sprites).
function nesScene(width, height, mirroring = 'vertical') {
  const ppu = new VirtualPpu(mirroring, { width, height });
  ppu.chr.fill(0xff, 16, 24);
  ppu.chr.fill(0xff, 32, 48);
  ppu.write(0x3f00, [0x0f, 0x11, 0x12, 0x13]);
  ppu.write(0x3f10, [0x0f, 0x21, 0x22, 0x2a]);
  return ppu;
}
function nesRender(ppu, options = {}) {
  const indices = new Uint8Array(ppu.width * ppu.height);
  new PpuRenderer().render(ppu, system, new Uint8ClampedArray(ppu.width * ppu.height * 4), {
    ...options,
    indices,
  });
  return (x, y) => indices[y * ppu.width + x];
}

{
  // A 640x360 picture on the 1024x480 plane.
  const ppu = nesScene(640, 360);
  const layer = new TileLayer(ppu);
  eq([layer.columns, layer.rows], [128, 60]);
  eq(
    [ppu.tableAt(70, 0), ppu.tableAt(100, 0), ppu.tableAt(70, 40), ppu.tableAt(10, 40)],
    [4, 5, 6, 2],
  );
  layer.set(70, 0, 1); // x 560, table 4
  layer.set(70, 40, 1); // x 560, y 320, table 6
  layer.set(10, 40, 1); // x 80, y 320, table 2
  let at = nesRender(ppu);
  eq([at(560, 0), at(559, 0), at(567, 7)], [0x11, 0x0f, 0x11], 'right half of the plane');
  eq([at(560, 320), at(80, 320), at(80, 319)], [0x11, 0x11, 0x0f], 'rows past line 239');
  eq([layer.get(70, 0), layer.get(70 + 128, 0)], [1, 1], 'columns wrap at 128');
  eq(layer.addressOf(10, 40), 0x2800 + 10 * 32 + 10);
  throws(() => layer.addressOf(70, 0), 'tables 4-7 have no PPU address');
  // Palettes in the extra tables.
  layer.setPalette(70, 0, 2);
  eq([layer.paletteAt(70, 0), layer.paletteAt(6, 0)], [2, 0]);
  ppu.write(0x3f09, 0x15);
  eq(nesRender(ppu)(560, 0), 0x15, 'palette 2 colour 1');
  // Eight tables of their own: mirroring is ignored, raw writes reach tables 0-3.
  ppu.write(0x2400, 1);
  eq([layer.get(32, 0), layer.get(0, 0), ppu.readTable(1, 0)], [1, 0, 1]);
  throws(() => ppu.writeTable(8, 0, 1));
  // Scroll wraps at 1024.
  ppu.setScroll(1030, 500);
  eq([ppu.scrollX, ppu.scrollY], [6, 20]);
  ppu.setScroll(0, 0);
  // Scroll splits up to the last line. Line 359 shows plane row 359 + y, so y = 121
  // brings plane row 0 (tile (70, 0), palette 2) there.
  ppu.setScrollSplits([{ line: 359, x: 560, y: 121 }]);
  eq(nesRender(ppu)(0, 359), 0x15, 'split on line 359');
  throws(() => ppu.setScrollSplits([{ line: 360, x: 0, y: 0 }]));
  ppu.setScrollSplits([]);
  // Debug views follow the plane and the picture.
  eq(drawNametables(ppu, system).length, 1024 * 480 * 4);
  eq(scrollSegments(ppu).at(-1).end, 360);
}
{
  // Sprites: Y has nine bits on a tall picture, X ten bits on a wide one.
  const ppu = nesScene(640, 360);
  ppu.setOamEntries([
    { x: 600, y: 299, tile: 2, attr: 0, slot: 0 },
    { x: 10, y: 354, tile: 2, attr: 0, slot: 1 },
  ]);
  eq([ppu.spriteX(0), ppu.spriteY(0), ppu.spriteY(2)], [600, 299, 511]);
  const at = nesRender(ppu);
  eq([at(600, 300), at(607, 307), at(600, 299)], [0x2a, 0x2a, 0x0f], 'sprite below line 255');
  eq([at(10, 355), at(10, 359)], [0x2a, 0x2a], 'clipped at the bottom');
  eq(spritesPerLine(ppu).length, 360);
  // A raw OAM image: sprites hidden at 240 lines stay hidden.
  const raw = new Uint8Array(256).fill(0xff);
  raw.set([100, 2, 0, 20], 0);
  ppu.setOamBytes(raw);
  eq([ppu.spriteY(0), ppu.spriteY(1), ppu.spriteX(0)], [100, 511, 20]);
}
{
  // Width 256 and height 240 keep hardware behaviour.
  const ppu = nesScene(256, 240);
  ppu.setOamEntries([{ x: 300, y: 300, tile: 2, attr: 0, slot: 0 }]);
  eq([ppu.spriteX(0), ppu.spriteY(0), ppu.planeWidth], [44, 44, 512]);
}
{
  // Console, frame and snapshots.
  const nes = new NesConsole(system, 'vertical', { width: 640, height: 360 });
  eq(
    [nes.width, nes.height, nes.frame.length, nes.render().length],
    [640, 360, 640 * 360 * 4, 640 * 360 * 4],
  );
  const puts = [];
  blitFrame(
    { putImageData: (im) => puts.push([im.width, im.height]) },
    nes.frame,
    (d, w, h) => ({ data: d, width: w, height: h }),
    360,
  );
  eq(puts, [[640, 360]]);
  new TileLayer(nes.ppu).set(100, 50, 7);
  nes.ppu.setOamEntries([{ x: 600, y: 300, tile: 2, attr: 0, slot: 0 }]);
  const snap = nes.snapshot();
  eq(
    [snap.ppu.width, snap.ppu.height, snap.ppu.vram.length, snap.ppu.oamYHigh[0]],
    [640, 360, 8192, 1],
  );
  const copy = new NesConsole(system, 'vertical', { width: 640, height: 360 });
  copy.restore(JSON.parse(JSON.stringify(snap)));
  eq(
    [new TileLayer(copy.ppu).get(100, 50), copy.ppu.spriteX(0), copy.ppu.spriteY(0)],
    [7, 600, 300],
  );
  throws(() => new NesConsole(system, 'vertical', { width: 640 }).restore(snap), 'height differs');
  const tallOnly = new NesConsole(system, 'vertical', { height: 300 }).snapshot();
  eq(['width' in tallOnly.ppu, tallOnly.ppu.height, tallOnly.ppu.vram.length], [false, 300, 4096]);
}
{
  // SheetRenderer sprites on a tall picture.
  const chr = new Uint8Array(8192);
  chr.fill(0xff, 32, 48);
  const graphics = { chr, spriteRGB: () => [9, 8, 7] };
  const out = new Uint8ClampedArray(320 * 300 * 4);
  new SheetRenderer().objects(
    [{ x: 300, y: 279, tile: 2, attr: 0, slot: 0 }],
    graphics,
    new Uint8Array(320 * 300),
    out,
    300,
  );
  const px = (x, y) => out[(y * 320 + x) * 4 + 3];
  eq([px(300, 280), px(307, 287), px(300, 279)], [255, 255, 0], 'sprite below line 239');
}

// ---- SNES --------------------------------------------------------------------------
eq([SNES_MIN_HEIGHT, SNES_MAX_HEIGHT], [224, 360]);
for (const h of [223, 361, 1.5])
  throws(() => new VirtualSnesPpu({ height: h }), `height ${h} refused`);
eq(mapEntries(4), [128, 64]);
eq(mapEntries(3), [64, 64]);

const RED = rgb15(248, 0, 0),
  WHITE = rgb15(248, 248, 248),
  GREY = rgb15(64, 64, 64);
function snesScene(width, height) {
  const c = new SnesConsole({ width, height });
  const p = c.ppu;
  p.mode = 1;
  p.mainScreen = LAYER.BG1 | LAYER.OBJ;
  Object.assign(p.bg[0], { tilemap: 0x0000, chars: 0x4000, mapSize: 4 });
  p.obj.chars = 0x6000;
  p.obj.size = 0; // 8 / 16
  p.writeVram(0x4000 + 16, encodeTile(new Array(64).fill(1), 4));
  p.writeVram(0x6000, encodeTile(new Array(64).fill(1), 4));
  p.writeCgram(0, [GREY, RED]);
  p.writeCgram(128, [0, WHITE]);
  return c;
}
function snesFrame(c) {
  const colors = new Uint16Array(c.width * c.height);
  c.renderer.render(c.ppu, c.frame, { colors, spriteLimit: c.spriteLimit });
  return (x, y) => colors[y * c.width + x];
}
{
  const c = snesScene(640, 360);
  eq([c.width, c.height, c.frame.length], [640, 360, 640 * 360 * 4]);
  eq(c.ppu.mapAddress(0, 100, 40), 7 * 0x400 + 8 * 32 + 4, '128x64 map: screen 7 of 8');
  c.ppu.setMapEntry(0, 70, 40, mapEntry(1)); // x 560, y 320
  let at = snesFrame(c);
  eq([at(560, 320), at(567, 327), at(559, 320), at(560, 319)], [RED, RED, GREY, GREY]);
  c.ppu.bg[0].scrollX = 1024 + 8;
  eq(snesFrame(c)(552, 320), RED, 'map wraps at 1024 pixels');
  c.ppu.bg[0].scrollX = 0;
  // Sprites: X past 512, Y past 255, Y -4 wraps in from the top.
  c.ppu.setSprites([
    { x: 600, y: 300, tile: 0 },
    { x: 20, y: -4, tile: 0 },
  ]);
  eq(
    [c.ppu.sprite(0).x, c.ppu.sprite(0).y, c.ppu.sprite(1).y, c.ppu.sprite(2).x],
    [600, 300, 508, -256],
  );
  at = snesFrame(c);
  eq([at(600, 300), at(607, 307), at(600, 308)], [WHITE, WHITE, GREY], 'sprite at (600, 300)');
  eq([at(20, 0), at(20, 3), at(20, 4)], [WHITE, WHITE, GREY], 'Y -4 wraps in from the top');
  // Raw OAM: Y 224..255 keeps meaning "above the top".
  const raw = new VirtualSnesPpu();
  raw.setSprites([
    { x: 5, y: 248, tile: 0 },
    { x: -8, y: 10, tile: 0 },
  ]);
  c.ppu.setOamBytes(raw.oam);
  eq(
    [c.ppu.sprite(0).y, c.ppu.sprite(1).x, c.ppu.sprite(1).y, c.ppu.sprite(2).x],
    [504, -8, 10, -256],
  );
  // HDMA lines and snapshots.
  c.ppu.setHdma([{ line: 359, target: 'brightness', value: 0 }]);
  eq(snesFrame(c)(0, 359), 0, 'HDMA on line 359');
  throws(() => c.ppu.setHdma([{ line: 360, target: 'brightness', value: 0 }]));
  const snap = c.snapshot();
  eq([snap.ppu.width, snap.ppu.height, snap.ppu.oamYHigh[0]], [640, 360, 1]);
  const copy = new SnesConsole({ width: 640, height: 360 });
  copy.restore(JSON.parse(JSON.stringify(snap)));
  eq([copy.ppu.sprite(0).y, copy.ppu.hdma.length], [504, 1]);
  throws(() => new SnesConsole({ width: 640 }).restore(snap), 'height differs');
  const plain = new SnesConsole().snapshot();
  eq(['height' in plain.ppu, 'oamYHigh' in plain.ppu], [false, false]);
}
{
  // Mode 7 on a tall picture.
  const c = new SnesConsole({ height: 300 });
  const p = c.ppu;
  p.mode = 7;
  p.mainScreen = LAYER.BG1;
  const pixels = [...new Array(64).fill(0), ...new Array(64).fill(1), ...new Array(64).fill(2)];
  const map = Array.from({ length: 128 * 128 }, (_, i) => (((i & 127) + (i >> 7)) & 1 ? 2 : 1));
  p.writeVram(0, mode7Words(map, pixels));
  p.writeCgram(0, [GREY, RED, WHITE]);
  let at = snesFrame(c);
  eq([at(0, 280), at(0, 288)], [WHITE, RED], 'plane below line 223');
  p.mode7.flipY = true;
  at = snesFrame(c);
  eq([at(0, 299), at(0, 291)], [RED, WHITE], 'flipY mirrors the whole height');
  const persp = mode7Perspective({
    x: 512,
    y: 512,
    angle: 0,
    height: 32,
    horizon: 80,
    pictureWidth: 640,
    pictureHeight: 360,
  });
  eq([persp.hdma.length, persp.hdma.at(-1).line, persp.regs.scrollX], [360 - 81, 359, 512 - 320]);
  eq(
    mode7Perspective({ x: 512, y: 512, angle: 0, height: 32, horizon: 80, width: 320 }).regs
      .scrollX,
    352,
  );
}

// ---- pictureSizeFor -------------------------------------------------------------------
{
  const nes = { minWidth: 256, maxWidth: 640, minHeight: 240, maxHeight: 360 };
  eq(pictureSizeFor(1920, 1080, 3, nes), { width: 640, height: 360 }, '1080p at 3x');
  eq(pictureSizeFor(1920, 1080, 4, nes), { width: 480, height: 270 }, '1080p at 4x');
  eq(pictureSizeFor(1280, 720, 4, nes), { width: 320, height: 240 }, 'clamped to the minimum');
  eq(pictureSizeFor(3840, 2160, 2, nes), { width: 640, height: 360 }, 'clamped to the maximum');
  throws(() => pictureSizeFor(1920, 1080, 0, nes));
  throws(() => pictureSizeFor(1920, 1080, 2, { ...nes, minWidth: 700 }));
}

console.log(`PASS big picture (${checks} checks)`);
