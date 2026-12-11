// render2d Phase 13, NES: drawNesTo(nes, stage) against NesConsole.render(), pixel for
// pixel, over random PPU states: every mirroring, both pattern tables, scroll and scroll
// splits, 8x8 and 8x16 sprites, behind-background sprites, the per-line limit, the left-8
// clips, layers off, a wide and tall picture; then caching, options and errors.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import { NesConsole } from '@rosie-engine/nes';
import {
  drawNesTo,
  nesStageDraw,
  useNesRender2d,
  STYLE_NES_STRICT,
} from '@rosie-engine/nes/render2d';
import { Stage, StageGl, rgba, checkOnly } from '@rosie-engine/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);

let seed = 1234;
const rnd = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
const system = Array.from({ length: 64 }, (_, i) => [
  (i * 37) & 255,
  (i * 91) & 255,
  (i * 53) & 255,
]);

function randomize(nes, { sprites16 = !!rnd(2) } = {}) {
  const ppu = nes.ppu;
  for (let i = 0; i < ppu.chr.length; i++) ppu.chr[i] = rnd(3) ? rnd(256) : 0;
  for (let i = 0; i < ppu.vram.length; i++) ppu.vram[i] = rnd(256);
  for (let i = 0; i < 32; i++) ppu.palette[i] = rnd(64);
  const oam = Array.from({ length: 256 }, () => rnd(256));
  // Crowd some lines to hit the 8-per-line limit.
  for (let i = 0; i < 64; i += 3) oam[i * 4] = 100 + (i & 7);
  ppu.setOamBytes(oam);
  for (let i = 0; i < 64; i++) {
    ppu.oamXHigh[i] = ppu.wide ? rnd(3) : 0;
    ppu.oamYHigh[i] = ppu.tall ? rnd(2) : 0;
  }
  ppu.control.backgroundTable = rnd(2);
  ppu.control.spriteTable = rnd(2);
  ppu.control.spriteHeight = sprites16 ? 16 : 8;
  ppu.mask.showBackground = rnd(6) !== 0;
  ppu.mask.showSprites = rnd(6) !== 0;
  ppu.mask.backgroundLeft = !!rnd(2);
  ppu.mask.spritesLeft = !!rnd(2);
  ppu.setScroll(rnd(1024), rnd(480));
  const splits = [];
  for (let line = 1 + rnd(40); line < ppu.height; line += 1 + rnd(70))
    splits.push({ line, x: rnd(1024) - 300, y: rnd(480) });
  ppu.setScrollSplits(splits);
  ppu.revisions.chr++;
  ppu.revisions.vram++;
}

function compare(nes, name, opts = {}) {
  const stage = new Stage(nes.width, nes.height);
  stage.begin();
  drawNesTo(nes, stage, opts);
  const got = fnv32(stage.render());
  const hit = nes.sprite0Hit;
  eq(got, fnv32(nes.render()), name);
  eq(hit, nes.renderer.sprite0Hit, `${name}: sprite-0 hit`);
  if (hit) hits++;
  return stage;
}
let hits = 0;

// The translation keeps to the hardware rules of STYLE_NES_STRICT (the ones past the look):
// what the console draws, the strict style allows.
const NEW_RULES = [
  'spritesPerFrame',
  'spriteSizes',
  'tileCount',
  'paletteBlock',
  'backgroundLayers',
  'effects',
];
function strict(con, name) {
  const stage = new Stage(con.width, con.height, checkOnly(STYLE_NES_STRICT));
  stage.begin();
  drawNesTo(con, stage);
  eq(
    stage.violations.filter((v) => NEW_RULES.includes(v.rule)),
    [],
    `${name}: STYLE_NES_STRICT`,
  );
}

// ---- random states ----
for (const mirroring of ['horizontal', 'vertical', 'single0', 'single1', 'four'])
  for (let k = 0; k < 6; k++) {
    const nes = new NesConsole(system, mirroring);
    randomize(nes);
    nes.spriteLimit = [true, false, 3][k % 3];
    compare(nes, `${mirroring} ${k}`);
    strict(nes, `${mirroring} ${k}`);
  }
for (const [w, h] of [
  [432, 240],
  [640, 360],
]) {
  const nes = new NesConsole(system, 'vertical', { width: w, height: h });
  for (let k = 0; k < 3; k++) {
    randomize(nes);
    nes.spriteLimit = 20;
    compare(nes, `${w}x${h} ${k}`);
  }
}

ok(hits >= 10, `random states hit sprite 0 (${hits} times)`);

// ---- sprite-0 hit, by hand: the hardware-features cases, through drawTo ----
{
  const nes = new NesConsole(system);
  const ppu = nes.ppu;
  ppu.write(0x0010 + 2, [0b00010000]); // tile 1: one opaque pixel at (3, 2)
  ppu.write(0x0020, [0xff, 0xff]); // tile 2: opaque rows 0 and 1
  ppu.write(0x2000 + 1 * 32 + 2, [1]); // cell (2, 1): pixel (19, 10)
  const hitOf = () => {
    const stage = new Stage(256, 240);
    stage.begin();
    drawNesTo(nes, stage);
    return nesStageDraw(nes).sprite0Hit;
  };
  eq(hitOf(), null, 'no sprite 0 over the background');
  ppu.setOamEntries([{ x: 14, y: 8, tile: 2, attr: 0x20, slot: 0 }]);
  eq(hitOf(), { x: 19, y: 10 }, 'hit even behind the background');
  ppu.setOamEntries([
    { x: 14, y: 8, tile: 0, attr: 0, slot: 0 },
    { x: 14, y: 8, tile: 2, attr: 0, slot: 1 },
  ]);
  eq(hitOf(), null, 'only sprite 0 counts');
  ppu.setOamEntries([{ x: 14, y: 8, tile: 2, attr: 0, slot: 0 }]);
  ppu.mask.showBackground = false;
  eq(hitOf(), null, 'background off: no hit');
  ppu.mask.showBackground = true;
  ppu.mask.showSprites = false;
  eq(hitOf(), null, 'sprites off: no hit');
  ppu.mask.showSprites = true;
  // A scroll from scanlineScroll moves the background pixel too.
  nes.renderOptions.scanlineScroll = () => ({ x: 1, y: 0 });
  eq(hitOf(), { x: 18, y: 10 }, 'scanlineScroll');
  nes.renderOptions = {};
  ppu.write(0x2000 + 1 * 32 + 2, [0]);
  ppu.write(0x2000 + 1 * 32 + 0, [1]); // pixel (3, 10)
  ppu.setOamEntries([{ x: 0, y: 8, tile: 2, attr: 0, slot: 0 }]);
  eq(hitOf(), { x: 3, y: 10 }, 'left edge, no clipping');
  ppu.mask.backgroundLeft = false;
  eq(hitOf(), null, 'left edge clipped');
  ppu.mask.backgroundLeft = true;
  // Never on the last column.
  ppu.write(0x2000 + 1 * 32 + 0, [0]);
  ppu.write(0x2000 + 1 * 32 + 31, [1]); // tile 1 at x 248: pixel (251, 10)
  ppu.setScroll(-4, 0); // moves it to x 255
  ppu.setOamEntries([{ x: 248, y: 8, tile: 2, attr: 0, slot: 0 }]);
  eq(hitOf(), null, 'not on x 255');
  ppu.setScroll(0, 0);
  eq(hitOf(), { x: 251, y: 10 });
  // The console reports whichever path drew last.
  nes.render();
  eq(nes.sprite0Hit, nes.renderer.sprite0Hit);
  useNesRender2d(nes);
  ppu.setScroll(-4, 0);
  nes.render();
  eq(nes.sprite0Hit, null, 'render() through render2d');
}

// ---- the sprite rules, by hand ----
{
  const nes = new NesConsole(system);
  const ppu = nes.ppu;
  ppu.chr.fill(0xff, 0, 32); // tiles 0 and 1: colour 3 everywhere
  ppu.vram.fill(0);
  ppu.palette.set([1, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 0, 0, 0, 9]);
  ppu.revisions.chr++;
  ppu.revisions.vram++;
  // Sprite 0 behind the background, sprite 1 in front: sprite 0 still wins, so the
  // background shows where they overlap.
  ppu.setOamEntries([
    { slot: 0, x: 20, y: 20, tile: 0, attr: 0x20 },
    { slot: 1, x: 24, y: 20, tile: 0, attr: 0x01 },
  ]);
  ppu.mask.showBackground = true;
  ppu.mask.showSprites = true;
  const stage = compare(nes, 'behind wins');
  const p = new Uint32Array(stage.render().slice().buffer);
  const col = (i) => (rgba(...system[ppu.palette[i]]) | 0xff000000) >>> 0;
  eq([p[21 * 256 + 25], p[21 * 256 + 30]], [col(3), col(23)], 'background, then sprite 1');
  ppu.mask.showBackground = false;
  const q = new Uint32Array(compare(nes, 'no background').render().slice().buffer);
  eq(q[21 * 256 + 25], col(19), 'the behind sprite shows on the backdrop');
}

// ---- caching and the GPU ----
{
  const nes = new NesConsole(system);
  randomize(nes);
  nes.ppu.mask.showBackground = true;
  const stage = new Stage(256, 240);
  stage.begin();
  drawNesTo(nes, stage);
  const first = stage.frame().commands.find((c) => c.kind === 'tilemap');
  stage.begin();
  drawNesTo(nes, stage);
  const again = stage.frame().commands.find((c) => c.kind === 'tilemap');
  ok(
    first.map === again.map && first.tileset === again.tileset,
    'unchanged: the same map and tiles',
  );
  nes.ppu.vram[5] ^= 1;
  nes.ppu.revisions.chr++;
  stage.begin();
  drawNesTo(nes, stage);
  const changed = stage.frame().commands.find((c) => c.kind === 'tilemap');
  ok(changed.map !== first.map && changed.tileset !== first.tileset, 'changed: new ones');
  // Frames with only these commands stay on the GPU; sprite planes are uploaded each frame.
  nes.ppu.mask.showSprites = true;
  stage.begin();
  drawNesTo(nes, stage);
  const f = stage.frame();
  ok(!f.software);
  ok(f.commands.filter((c) => c.kind === 'image').every((c) => c.live));
  // layer moves everything; drawTo can share the frame with other drawing.
  stage.begin();
  drawNesTo(nes, stage, { layer: 10 });
  eq(
    [...new Set(stage.frame().commands.map((c) => c.layer))].sort((a, b) => a - b),
    [8, 9, 10, 11].filter((l) => stage.frame().commands.some((c) => c.layer === l)),
  );
  stage.begin();
  stage.view(30, 40);
  stage.clip(1, 1, 2, 2);
  drawNesTo(nes, stage);
  stage.rect(0, 0, 4, 4, rgba(1, 2, 3), { layer: 20 });
  const p = new Uint32Array(stage.render().slice().buffer);
  const n = new Uint32Array(nes.render().slice().buffer);
  eq(
    [p[0], p[300]],
    [(rgba(1, 2, 3) | 0xff000000) >>> 0, n[300]],
    'view and clip reset; the rect on top',
  );
  eq(nesStageDraw(nes).droppedSprites, nes.renderer.droppedSprites, 'the same sprites dropped');
  throws(() => drawNesTo(nes, new Stage(256, 224)), /the Stage is 256x224, the PPU 256x240/);
  // A GPU backend draws the NES frame (fake GL: it only has to run).
  const gl = new Proxy(
    {
      drawingBufferWidth: 256,
      drawingBufferHeight: 240,
      getParameter: () => 4096,
      getShaderParameter: () => true,
      getProgramParameter: () => true,
      getUniformLocation: (_, name) => ({ name }),
    },
    { get: (t, k) => (k in t ? t[k] : /^[A-Z_0-9]+$/.test(k) ? k : () => ({})) },
  );
  stage.begin();
  drawNesTo(nes, stage);
  new StageGl(gl).draw(stage);
  ok(true);
}

console.log(`render2d nes: ${checks} checks`);
