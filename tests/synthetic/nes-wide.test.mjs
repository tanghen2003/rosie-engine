// Synthetic tests for the wide NES picture: VirtualPpu/NesConsole `width`, the ninth
// sprite X bit, numeric sprite limits, snapshots, debug views and pictureWidthFor.
// Tiles and palettes are made up for the test.
import assert from 'node:assert/strict';
import {
  VirtualPpu,
  PpuRenderer,
  NesConsole,
  blitFrame,
  spriteBoxes,
  PPU_MIN_WIDTH,
  PPU_MAX_WIDTH,
  SheetRenderer,
} from '@rosie-engine/nes';
import { pictureWidthFor } from '@rosie-engine/web';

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

// Tile 1: solid color 1 (background). Tile 2: solid color 3 (sprites).
function scene(width) {
  const ppu = new VirtualPpu('vertical', { width });
  ppu.chr.fill(0xff, 16, 24);
  ppu.chr.fill(0xff, 32, 48);
  ppu.write(0x3f00, [0x0f, 0x11, 0x12, 0x13]);
  ppu.write(0x3f10, [0x0f, 0x21, 0x22, 0x2a]);
  return ppu;
}
function render(ppu, options = {}) {
  const r = new PpuRenderer();
  const indices = new Uint8Array(ppu.width * 240);
  r.render(ppu, system, new Uint8ClampedArray(ppu.width * 240 * 4), { ...options, indices });
  return { at: (x, y) => indices[y * ppu.width + x], r };
}

// Width validation --------------------------------------------------------------
eq([PPU_MIN_WIDTH, PPU_MAX_WIDTH], [256, 640]);
eq(new VirtualPpu().width, 256, 'default width');
for (const w of [255, 641, 256.5, NaN])
  throws(() => new VirtualPpu('vertical', { width: w }), `width ${w} refused`);
eq(
  [300, 427].map((width) => new VirtualPpu('vertical', { width }).width),
  [300, 427],
);
eq(new VirtualPpu('vertical', { width: 432 }).width, 432);

// Background shows more of the scroll plane -------------------------------------
{
  const ppu = scene(424);
  // Logical nametable 1 (plane x 256..511), column 40 = plane x 320.
  ppu.write(0x2400 + 8, 1);
  let f = render(ppu);
  eq([f.at(320, 0), f.at(319, 0), f.at(327, 7)], [0x11, 0x0f, 0x11], 'tile past x 255 drawn');
  ppu.setScroll(200, 0);
  f = render(ppu);
  eq(f.at(120, 0), 0x11, 'scroll moves the wide view');
  // Scrolled so the view crosses the right edge of the plane and wraps to x 0.
  ppu.write(0x2000, 1);
  ppu.setScroll(400, 0);
  f = render(ppu);
  eq([f.at(112, 0), f.at(111, 0)], [0x11, 0x0f], 'view wraps around the 512 plane');
}

// A width that is not a multiple of 8 shows part of the last tile column -------------
{
  const ppu = scene(427);
  ppu.write(0x2400 + 21, 1); // plane x 424..431
  ppu.setOamEntries([{ x: 423, y: 9, tile: 2, attr: 0, slot: 0 }]);
  const f = render(ppu);
  eq([f.at(423, 0), f.at(424, 0), f.at(426, 0)], [0x0f, 0x11, 0x11], 'partial tile drawn');
  eq([f.at(422, 10), f.at(423, 10), f.at(426, 10)], [0x0f, 0x2a, 0x2a], 'sprite clipped');
  const nes = new NesConsole(system, 'vertical', { width: 427 });
  eq([nes.width, nes.render().length], [427, 427 * 240 * 4]);
}

// Sprite X keeps nine bits on a wide picture -----------------------------------
{
  const ppu = scene(432);
  ppu.setOamEntries([
    { x: 300, y: 49, tile: 2, attr: 0, slot: 0 },
    { x: 428, y: 59, tile: 2, attr: 0, slot: 1 },
    { x: -4, y: 69, tile: 2, attr: 0, slot: 2 },
  ]);
  eq([ppu.spriteX(0), ppu.spriteX(1), ppu.spriteX(2)], [300, 428, 1020]);
  const f = render(ppu);
  eq([f.at(300, 50), f.at(307, 57), f.at(299, 50), f.at(44, 50)], [0x2a, 0x2a, 0x0f, 0x0f]);
  eq([f.at(431, 60), f.at(427, 60)], [0x2a, 0x0f], 'clipped at the right edge');
  eq(f.at(0, 70), 0x0f, 'negative X is off screen, not wrapped to the left');
  eq(
    spriteBoxes(ppu)
      .slice(0, 2)
      .map((b) => b.x),
    [300, 428],
    'debug boxes use the full X',
  );
  ppu.setOamBytes(new Uint8Array(256).fill(0xff));
  eq(ppu.spriteX(0), 255, 'a raw OAM image clears the ninth bits');
}
{
  // Width 256 keeps hardware behaviour: X is one byte and wraps.
  const ppu = scene(256);
  ppu.setOamEntries([{ x: 300, y: 49, tile: 2, attr: 0, slot: 0 }]);
  eq([ppu.spriteX(0), render(ppu).at(44, 50)], [44, 0x2a]);
}

// Sprite limits -------------------------------------------------------------------
{
  const ppu = scene(432);
  ppu.setOamEntries(
    Array.from({ length: 12 }, (_, i) => ({ x: i * 30, y: 99, tile: 2, attr: 0, slot: i })),
  );
  let f = render(ppu);
  eq(
    [f.at(210, 100), f.at(240, 100), f.r.droppedSprites],
    [0x2a, 0x0f, 4 * 8],
    'default 8 (4 dropped on each of 8 lines)',
  );
  f = render(ppu, { spriteLimit: 10 });
  eq([f.at(270, 100), f.at(300, 100), f.r.droppedSprites], [0x2a, 0x0f, 2 * 8], '10 per line');
  f = render(ppu, { spriteLimit: false });
  eq([f.at(330, 100), f.r.droppedSprites], [0x2a, 0], 'no limit');
  for (const bad of [0, 65, 2.5]) throws(() => render(ppu, { spriteLimit: bad }));
}

// NesConsole ----------------------------------------------------------------------
{
  const nes = new NesConsole(system, 'vertical', { width: 400 });
  eq([nes.width, nes.height, nes.ppu.width, nes.frame.length], [400, 240, 400, 400 * 240 * 4]);
  eq(nes.render().length, 400 * 240 * 4);
  const puts = [];
  blitFrame({ putImageData: (im) => puts.push([im.width, im.height]) }, nes.frame, (d, w, h) => ({
    data: d,
    width: w,
    height: h,
  }));
  eq(puts, [[400, 240]], 'blitFrame takes the width from the frame');

  nes.ppu.setOamEntries([{ x: 350, y: 9, tile: 2, attr: 0, slot: 0 }]);
  nes.spriteLimit = 12;
  const snap = nes.snapshot();
  eq([snap.ppu.width, snap.ppu.oamXHigh[0], snap.spriteLimit], [400, 1, 12]);
  const copy = new NesConsole(system, 'vertical', { width: 400 });
  copy.restore(JSON.parse(JSON.stringify(snap)));
  eq([copy.ppu.spriteX(0), copy.spriteLimit], [350, 12], 'snapshot round trip');
  throws(() => new NesConsole(system).restore(snap), 'wide snapshot into a 256 console');
  throws(
    () => copy.restore({ ...snap, ppu: { ...snap.ppu, width: undefined, oamXHigh: undefined } }),
    'narrow snapshot into a wide console',
  );
  throws(() => copy.restore({ ...snap, spriteLimit: 99 }), 'bad stored sprite limit');

  // Default consoles keep their old snapshot shape (no new keys, same hashes).
  const plain = new NesConsole(system).snapshot();
  eq(['width' in plain.ppu, 'oamXHigh' in plain.ppu], [false, false]);
}

// SheetRenderer sprites follow the background buffer's width ------------------------
{
  const chr = new Uint8Array(8192);
  chr.fill(0xff, 32, 48);
  const graphics = { chr, spriteRGB: () => [9, 8, 7] };
  const r = new SheetRenderer();
  const out = new Uint8ClampedArray(320 * 240 * 4);
  r.objects(
    [{ x: 300, y: 9, tile: 2, attr: 0, slot: 0 }],
    graphics,
    new Uint8Array(320 * 240),
    out,
  );
  const px = (x, y) => out[(y * 320 + x) * 4 + 3];
  eq([px(300, 10), px(307, 10), px(299, 10)], [255, 255, 0], 'sprite drawn past x 255');
  throws(() => r.objects([], graphics, new Uint8Array(100), out), 'background not width x 240');
}

// pictureWidthFor -----------------------------------------------------------------
{
  const o = { min: PPU_MIN_WIDTH, max: PPU_MAX_WIDTH };
  eq(pictureWidthFor(1920, 1080, 240, o), 427, '16:9 (426.7 rounds to 427)');
  eq(pictureWidthFor(1920, 1080, 240, { ...o, step: 8 }), 424, 'step 8');
  eq(pictureWidthFor(2560, 1080, 240, o), 569, '21:9');
  eq(pictureWidthFor(3440, 1080, 240, o), 640, '32:9 is clamped to the max');
  eq(pictureWidthFor(1600, 1000, 240, o), 384, '16:10');
  eq(pictureWidthFor(1024, 768, 240, o), 320, '4:3');
  eq(pictureWidthFor(800, 1200, 240, o), 256, 'portrait clamps to the min');
  eq(pictureWidthFor(1000, 600, 240, { min: 256, max: 512, step: 16 }), 400);
  throws(() => pictureWidthFor(0, 600, 240, o));
  throws(() => pictureWidthFor(800, 600, 240, { min: 260, max: 263, step: 8 }));
  throws(() => pictureWidthFor(800, 600, 240, { ...o, step: 0 }));
}

console.log(`PASS nes wide picture (${checks} checks)`);
