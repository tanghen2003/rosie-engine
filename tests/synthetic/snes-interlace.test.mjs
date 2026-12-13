// Synthetic tests for interlace (fidelity P5): an interlace console's picture is both
// fields woven together (twice as tall); other modes draw each line twice; modes 5 / 6
// with screen interlace read a different BG line per field; OBJ interlace halves sprites;
// HDMA lines are field lines; snapshots; the render2d translation. Tiles are made up: tile
// row r has color r + 1, so a pixel says which row it came from.
import assert from 'node:assert/strict';
import { SnesConsole, LAYER, encodeTile, mapEntry } from '@rosie-engine/snes';
import { drawSnesTo, snesStageDraw } from '@rosie-engine/snes/render2d';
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

const rows = encodeTile(
  Array.from({ length: 64 }, (_, i) => (i >> 3) + 1),
  4,
);
function setup(o = {}) {
  const c = new SnesConsole(o);
  const p = c.ppu;
  p.bg[0].tilemap = 0x1000;
  p.bg[0].chars = 0x4000;
  p.writeVram(0x4000 + 16, rows); // tile 1
  p.writeVram(0x4000 + 32, rows); // tile 2 (the right half of a 16-wide tile)
  for (let r = 0; r < 32; r++)
    for (let col = 0; col < 32; col++) p.setMapEntry(0, col, r, mapEntry(1));
  p.writeVram(0, rows); // sprite tile 0
  for (let n = 1; n < 256; n++) p.cgram[n] = n;
  p.revisions.cgram++;
  p.mainScreen = LAYER.BG1;
  p.subScreen = LAYER.BG1;
  return c;
}
function frame(c) {
  const colors = new Uint16Array(c.width * c.height);
  c.renderer.render(c.ppu, c.frame, { colors, spriteLimit: c.spriteLimit });
  return (x, y) => colors[y * c.width + x];
}

// ---- the console ----
{
  const c = setup({ interlace: true });
  eq([c.width, c.height, c.pixelAspect, c.frame.length], [256, 448, 2, 256 * 448 * 4]);
  const both = setup({ interlace: true, hires: true });
  eq([both.width, both.height, both.pixelAspect], [512, 448, 1]);
  const big = new SnesConsole({ width: 640, height: 360, interlace: true });
  eq(big.height, 720);
  big.render();
  ok(!('interlace' in setup().ppu.snapshot()));
  c.ppu.bgInterlace = true;
  c.ppu.objInterlace = true;
  const s = c.snapshot();
  eq([s.ppu.interlace, s.ppu.bgInterlace, s.ppu.objInterlace], [true, true, true]);
  const d = setup({ interlace: true });
  d.restore(s);
  eq([d.ppu.bgInterlace, d.ppu.objInterlace], [true, true]);
  d.restore(setup({ interlace: true }).snapshot());
  eq([d.ppu.bgInterlace, d.ppu.objInterlace], [false, false]);
  throws(() => setup().restore(s), /snapshot is interlaced, this PPU is not/);
}

// ---- other modes: each line twice ----
let seed = 3;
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
    l.scrollX = rnd(1024);
    l.scrollY = rnd(1024);
  }
  p.mainScreen = rnd(32);
  p.subScreen = rnd(32);
  Object.assign(p.colorMath, { layers: rnd(64), subScreen: !!rnd(2) });
  p.setHdma([{ line: 50 + rnd(100), target: 'brightness', value: rnd(16) }]);
}
for (const mode of [1, 3, 7, 5]) {
  const a = new SnesConsole({ interlace: true }),
    b = new SnesConsole();
  const s0 = seed;
  randomize(a, mode);
  a.ppu.bgInterlace = mode !== 5; // no effect outside modes 5 / 6
  seed = s0;
  randomize(b, mode);
  const fa = frame(a),
    fb = frame(b);
  let bad = null;
  for (let y = 0; y < 224 && !bad; y++)
    for (let x = 0; x < 256; x++)
      if (fa(x, 2 * y) !== fb(x, y) || fa(x, 2 * y + 1) !== fb(x, y)) {
        bad = `(${x}, ${y})`;
        break;
      }
  eq(bad, null, `mode ${mode}: each line twice`);
}

// ---- mode 5 with screen interlace: a BG line per field ----
{
  const c = setup({ interlace: true, hires: true });
  const p = c.ppu;
  p.mode = 5;
  let at = frame(c);
  eq([at(1, 0), at(1, 1), at(1, 2), at(1, 3)], [1, 1, 2, 2], 'without: each line twice');
  p.bgInterlace = true;
  at = frame(c);
  eq([at(1, 0), at(1, 1), at(1, 2), at(1, 3)], [1, 2, 3, 4], 'with: output row n is BG line n');
  eq([at(0, 15), at(0, 16)], [8, 1], 'even half-pixels (sub) too; the next tile row');
}

// ---- OBJ interlace ----
{
  const c = setup({ interlace: true });
  const p = c.ppu;
  p.mainScreen = LAYER.OBJ;
  p.obj.size = 0;
  p.setSprites([{ x: 0, y: 0, tile: 0, priority: 3 }]);
  let at = frame(c);
  eq([at(0, 3), at(0, 8), at(0, 15), at(0, 16)], [128 + 2, 128 + 5, 128 + 8, 0], 'doubled');
  p.objInterlace = true;
  at = frame(c);
  eq([at(0, 0), at(0, 3), at(0, 7), at(0, 8)], [128 + 1, 128 + 4, 128 + 8, 0], 'half as tall');
  eq(c.renderer.droppedSprites, 0);
  // Without interlace output, field 0: every other row.
  const n = setup();
  n.ppu.mainScreen = LAYER.OBJ;
  n.ppu.obj.size = 0;
  n.ppu.objInterlace = true;
  n.ppu.setSprites([{ x: 0, y: 0, tile: 0, priority: 3 }]);
  const an = frame(n);
  eq([an(0, 0), an(0, 1), an(0, 3), an(0, 4)], [128 + 1, 128 + 3, 128 + 7, 0]);
}

// ---- HDMA lines are field lines ----
{
  const c = setup({ interlace: true });
  c.ppu.setHdma([{ line: 100, target: 'brightness', value: 0 }]);
  const at = frame(c);
  eq([at(0, 199), at(0, 200), at(0, 201)], [at(0, 199), 0, 0]);
  ok(at(0, 199) !== 0, 'row 199 (field 1, line 99) still lit');
}

// ---- render2d: the same pixels ----
for (let k = 0; k < 4; k++) {
  const c = new SnesConsole({ interlace: true, hires: k >= 2 });
  randomize(c, [1, 5, 5, 6][k]);
  c.ppu.bgInterlace = !!(k & 1);
  c.ppu.objInterlace = k === 2;
  const stage = new Stage(c.width, c.height);
  stage.begin();
  drawSnesTo(c, stage);
  eq(stage.render().slice(), c.render().slice(), `render2d case ${k}`);
  eq(snesStageDraw(c).spriteFlags, c.renderer.spriteFlags);
}

console.log(`PASS snes interlace (${checks} checks)`);
