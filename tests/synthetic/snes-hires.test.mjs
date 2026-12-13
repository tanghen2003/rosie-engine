// Synthetic tests for hi-res output (fidelity P4): a hires console's picture is twice as
// wide; other modes draw each pixel twice; modes 5 and 6 use 16-pixel-wide tiles and
// interleave sub (even) and main (odd) half-pixels, with sprites and windows in pixels;
// mode 6 has offset-per-tile; pseudo hi-res interleaves any mode; a normal console shows
// the main half-pixels of modes 5 / 6; snapshots; the render2d translation. Tiles are
// made up.
import assert from 'node:assert/strict';
import { SnesConsole, LAYER, encodeTile, mapEntry, optEntry } from '@rosie-engine/snes';
import { drawSnesTo, snesStageDraw, STYLE_SNES_HIRES } from '@rosie-engine/snes/render2d';
import { Stage } from '@rosie-engine/render2d';

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};
const ok = (c, msg) => {
  assert.ok(c, msg);
  checks++;
};
const throws = (fn, re, msg) => {
  assert.throws(fn, re, msg);
  checks++;
};

const MAP1 = 0x1000,
  MAP2 = 0x1800,
  MAP3 = 0x3000,
  CHARS = 0x4000;
const FIXED = 0x7c00;
// BG1 / BG2 (4bpp in mode 1; BG2 2bpp in mode 5): map column c holds tile 2 * (c % 7) + 2,
// tiles solid: tile t has color t % 16 (4bpp) so a 16-wide tile shows colors t and t + 1.
function setup(o = {}) {
  const c = new SnesConsole(o);
  const p = c.ppu;
  for (let t = 1; t < 16; t++) p.writeVram(CHARS + t * 16, encodeTile(new Array(64).fill(t), 4));
  for (const [l, map] of [
    [0, MAP1],
    [1, MAP2],
  ]) {
    p.bg[l].tilemap = map;
    p.bg[l].chars = CHARS;
    for (let r = 0; r < 32; r++)
      for (let col = 0; col < 32; col++) p.setMapEntry(l, col, r, mapEntry(2 * (col % 7) + 1));
  }
  p.bg[2].tilemap = MAP3;
  for (let n = 1; n < 256; n++) p.cgram[n] = n;
  p.revisions.cgram++;
  p.fixedColor = FIXED;
  p.mainScreen = LAYER.BG1;
  p.subScreen = 0;
  return c;
}
function frame(c) {
  const colors = new Uint16Array(c.width * c.height);
  c.renderer.render(c.ppu, c.frame, { colors, spriteLimit: c.spriteLimit });
  return (x, y) => colors[y * c.width + x];
}

// ---- the console ----
{
  const c = setup({ hires: true });
  eq([c.width, c.height, c.frame.length, c.pixelAspect], [512, 224, 512 * 224 * 4, 0.5]);
  eq(setup().pixelAspect, 1);
  const wide = new SnesConsole({ width: 640, height: 360, hires: true });
  eq([wide.width, wide.ppu.width], [1280, 640], '640 wide becomes 1280');
  wide.render();
  // Snapshots carry hires only when on; restore checks it.
  ok(!('hires' in setup().ppu.snapshot()), 'not in a normal snapshot');
  const s = c.snapshot();
  eq(s.ppu.hires, true);
  throws(() => setup().restore(s), /snapshot is hi-res, this PPU is not/);
  throws(() => c.restore(setup().snapshot()), /snapshot is not hi-res, this PPU is/);
  c.ppu.pseudoHires = true;
  const s2 = c.snapshot();
  eq(s2.ppu.pseudoHires, true);
  const d = setup({ hires: true });
  d.restore(s2);
  eq(d.ppu.pseudoHires, true);
  d.restore(s);
  eq(d.ppu.pseudoHires, false);
}

// ---- other modes draw each pixel twice ----
let seed = 7;
const rnd = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
function randomize(c, mode) {
  const p = c.ppu;
  for (let i = 0; i < p.vram.length; i++) p.vram[i] = rnd(3) ? rnd(65536) : 0;
  for (let i = 0; i < 256; i++) p.cgram[i] = rnd(32768);
  for (let i = 0; i < p.oam.length; i++) p.oam[i] = rnd(256);
  p.revisions.vram++;
  p.revisions.cgram++;
  p.revisions.oam++;
  p.mode = mode;
  for (const l of p.bg) {
    l.tilemap = rnd(32) * 0x400;
    l.chars = rnd(8) * 0x1000;
    l.mapSize = rnd(4);
    l.bigTiles = !rnd(3);
    l.scrollX = rnd(1024);
    l.scrollY = rnd(1024);
  }
  p.obj.size = rnd(6);
  p.mainScreen = rnd(32);
  p.subScreen = rnd(32);
  Object.assign(p.colorMath, {
    layers: rnd(64),
    subtract: !!rnd(2),
    half: !!rnd(2),
    subScreen: !!rnd(2),
  });
  p.fixedColor = rnd(32768);
}
for (let k = 0; k < 6; k++) {
  const mode = [0, 1, 3, 7, 2, 4][k];
  const hi = new SnesConsole({ hires: true }),
    lo = new SnesConsole();
  const s0 = seed;
  randomize(hi, mode);
  seed = s0;
  randomize(lo, mode);
  const a = frame(hi),
    b = frame(lo);
  let bad = null;
  for (let y = 0; y < 224 && !bad; y++)
    for (let x = 0; x < 256; x++)
      if (a(2 * x, y) !== b(x, y) || a(2 * x + 1, y) !== b(x, y)) {
        bad = `(${x}, ${y})`;
        break;
      }
  eq(bad, null, `mode ${mode} in a hires console is the normal picture, each pixel twice`);
}

// ---- mode 5: 16-wide tiles, sub / main half-pixels ----
{
  const c = setup({ hires: true });
  const p = c.ppu;
  p.mode = 5;
  let at = frame(c);
  // Map column 0 is tile 1 (color 1) and 2 (color 2), 16 half-pixels.
  eq(
    [at(1, 0), at(7, 0), at(9, 0), at(15, 0), at(17, 0)],
    [1, 1, 2, 2, 3],
    'main: odd half-pixels',
  );
  // As bsnes: a transparent sub pixel shows CGRAM 0 (the fixed color is only what math
  // uses for it).
  p.cgram[0] = 0x0123;
  p.revisions.cgram++;
  eq([at(0, 0), at(8, 0)], [0, 0], 'even half-pixels: the sub screen (CGRAM 0)');
  eq([frame(c)(0, 0)], [0x0123]);
  p.cgram[0] = 0;
  p.revisions.cgram++;
  p.subScreen = LAYER.BG1;
  at = frame(c);
  eq([at(0, 0), at(8, 0)], [1, 2], 'sub screen shows BG1 too');
  // Color math reaches the even half-pixels too: with the fixed color ...
  Object.assign(p.colorMath, { layers: LAYER.BG1, subScreen: false, subtract: false, half: false });
  p.fixedColor = 0x0020;
  at = frame(c);
  eq([at(0, 0), at(1, 0)], [1 | 0x20, 1 | 0x20], 'sub + fixed, main + fixed');
  // ... and with the main color when math is on the sub screen (BG1 color 1 on both).
  p.colorMath.subScreen = true;
  at = frame(c);
  eq([at(0, 0), at(1, 0)], [2, 2], 'sub + main, main + sub');
  p.colorMath.layers = 0;
  p.colorMath.subScreen = false;
  p.fixedColor = FIXED;
  // Horizontal scroll counts pixels: 1 moves two half-pixels.
  p.bg[0].scrollX = 1;
  at = frame(c);
  eq([at(5, 0), at(7, 0)], [1, 2]);
  p.bg[0].scrollX = 0;
  // BG2 is 2bpp in mode 5: tile 1 read as 2bpp.
  p.mainScreen = LAYER.BG2;
  ok(frame(c)(1, 0) < 4, 'BG2 colors 0-3');
  p.mainScreen = LAYER.BG1 | LAYER.OBJ;
  p.subScreen = 0;
  // A sprite at x 4 (8 pixels) covers half-pixels 8-23.
  p.writeVram(0, encodeTile(new Array(64).fill(5), 4));
  p.writeCgram(128 + 5, [0x03e0]);
  p.obj.size = 0;
  p.setSprites([{ x: 4, y: 0, tile: 0, priority: 3 }]);
  at = frame(c);
  eq([at(7, 0), at(9, 0), at(23, 0), at(25, 0)], [1, 0x03e0, 0x03e0, 4], 'sprite in pixels');
  // A window over pixels 0-9 hides BG1 on half-pixels 0-19.
  p.setSprites([]);
  Object.assign(p.window.layers[0], { w1: true });
  p.window.spans[0] = { left: 0, right: 9 };
  p.window.main = LAYER.BG1;
  at = frame(c);
  eq([at(19, 0), at(21, 0)], [0, 3], 'window in pixels');
}

// ---- mode 6: offset-per-tile, columns of 16 half-pixels ----
{
  const c = setup({ hires: true });
  const p = c.ppu;
  p.mode = 6;
  p.setMapEntry(2, 0, 0, optEntry({ x: 16 })); // screen column 1: two map columns on
  const at = frame(c);
  eq([at(15, 0), at(17, 0), at(25, 0), at(33, 0)], [2, 7, 8, 5], 'column 1 reads map column 3');
  ok(at(35, 0) === 5, 'column 2 unchanged');
}

// ---- pseudo hi-res ----
{
  const c = setup({ hires: true });
  const p = c.ppu;
  p.subScreen = LAYER.BG2;
  p.bg[1].scrollX = 8; // BG2 one map column on
  let at = frame(c);
  eq([at(0, 0), at(1, 0)], [1, 1], 'mode 1: each pixel twice (main)');
  p.pseudoHires = true;
  at = frame(c);
  eq([at(0, 0), at(1, 0), at(16, 0), at(17, 0)], [3, 1, 5, 3], 'sub then main');
  // No effect on a normal console.
  const n = setup();
  n.ppu.subScreen = LAYER.BG2;
  n.ppu.pseudoHires = true;
  eq(frame(n)(0, 0), 1);
}

// ---- pseudo hi-res with direct color: the sub half-pixels use it too ----
{
  // Mode 3 BG1 (8bpp) on both screens, no color math: each sub half-pixel shows the same
  // BG1 pixel as its main half, so both take the direct color.
  const c = setup({ hires: true });
  const p = c.ppu;
  p.mode = 3;
  p.directColor = true;
  p.subScreen = LAYER.BG1;
  p.pseudoHires = true;
  const at = frame(c);
  ok(at(1, 0) !== 0, 'BG1 shows');
  eq([at(0, 0), at(2, 0), at(4, 0)], [at(1, 0), at(3, 0), at(5, 0)], 'sub = main, direct');
}

// ---- modes 5 / 6 on a normal console: the main half-pixels ----
{
  const c = setup();
  c.ppu.mode = 5;
  const at = frame(c);
  eq([at(0, 0), at(3, 0), at(4, 0), at(8, 0)], [1, 1, 2, 3], 'pixel x is half-pixel 2x + 1');
}

// ---- HDMA from mode 1 to mode 5 ----
{
  const c = setup({ hires: true });
  c.ppu.setHdma([{ line: 100, target: 'mode', mode: 5 }]);
  const at = frame(c);
  eq([at(0, 99), at(1, 99), at(9, 99)], [1, 1, 1], 'mode 1 above');
  eq([at(0, 100), at(1, 100), at(9, 100)], [0, 1, 2], 'mode 5 below (sub: CGRAM 0)');
}

// ---- render2d: the same pixels ----
for (let k = 0; k < 4; k++) {
  const c = new SnesConsole({ hires: true });
  randomize(c, [1, 5, 6, 3][k]);
  c.ppu.pseudoHires = !!(k & 1);
  const stage = new Stage(c.width, c.height);
  stage.begin();
  drawSnesTo(c, stage);
  const got = stage.render().slice();
  eq(got, c.render().slice(), `render2d case ${k}`);
  eq(snesStageDraw(c).spriteFlags, c.renderer.spriteFlags);
  eq(snesStageDraw(c).droppedSprites, c.renderer.droppedSprites);
}
throws(() => {
  const stage = new Stage(256, 224);
  stage.begin();
  drawSnesTo(setup({ hires: true }), stage);
}, /the Stage is 256x224, the PPU 512x224/);

// ---- STYLE_SNES_HIRES ----
eq(STYLE_SNES_HIRES.resolution.sizes, [
  [512, 224],
  [512, 239],
  [512, 448],
  [512, 478],
  [256, 448],
  [256, 478],
]);
new Stage(256, 478, STYLE_SNES_HIRES); // an interlace-only console
eq([STYLE_SNES_HIRES.colorsPerTile.limit, STYLE_SNES_HIRES.backgroundLayers.limit], [16, 2]);
new Stage(512, 448, STYLE_SNES_HIRES);
throws(() => new Stage(256, 224, STYLE_SNES_HIRES), /256x224/);

console.log(`PASS snes hi-res (${checks} checks)`);
