// render2d Phase 13, SNES: drawSnesTo(snes, stage) against SnesConsole.render(), pixel
// for pixel, over random PPU states: modes 0, 1, 3 and 7, 16x16 tiles, every map size,
// priorities and bg3Priority, sprites of every size and the line limits, main and sub
// screens, colour math, the fixed colour, brightness and force blank, mosaic, windows and
// the colour window, HDMA of every kind, a wide and tall picture, the sprite priority
// rotation and drop order, offset-per-tile; then options and errors.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import { SnesConsole } from '@rosie-engine/snes';
import { drawSnesTo, snesStageDraw, STYLE_SNES_STRICT } from '@rosie-engine/snes/render2d';
import { Stage, checkOnly } from '@rosie-engine/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);

let seed = 77;
const rnd = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
const pick = (a) => a[rnd(a.length)];
const lw = () => ({
  w1: !rnd(3),
  w1Invert: !!rnd(2),
  w2: !rnd(3),
  w2Invert: !!rnd(2),
  logic: pick(['or', 'and', 'xor', 'xnor']),
});

function randomize(snes, o = {}) {
  const ppu = snes.ppu,
    H = ppu.height;
  for (let i = 0; i < ppu.vram.length; i++) ppu.vram[i] = rnd(4) ? rnd(65536) : 0;
  for (let i = 0; i < 256; i++) ppu.cgram[i] = rnd(32768);
  for (let i = 0; i < ppu.oam.length; i++) ppu.oam[i] = rnd(256);
  for (let i = 0; i < 128; i += 2) ppu.oam[i * 4 + 1] = 90 + (i & 7); // crowd some lines
  for (let i = 0; i < 128; i++) {
    ppu.oamXHigh[i] = ppu.wide ? rnd(4) : 0;
    ppu.oamYHigh[i] = ppu.tall ? rnd(2) : 0;
  }
  ppu.revisions.vram++;
  ppu.revisions.cgram++;
  ppu.revisions.oam++;
  ppu.mode = o.mode ?? pick([0, 1, 3, 7]);
  ppu.bg3Priority = !!rnd(2);
  for (const l of ppu.bg) {
    l.tilemap = rnd(32) * 0x400;
    l.mapSize = rnd(ppu.wide ? 5 : 4);
    l.chars = rnd(8) * 0x1000;
    l.bigTiles = !rnd(3);
    l.scrollX = rnd(2048) - 1024;
    l.scrollY = rnd(2048) - 1024;
    l.mosaic = !rnd(4);
  }
  ppu.obj.chars = rnd(4) * 0x2000;
  ppu.obj.gap = rnd(4);
  ppu.obj.size = rnd(6);
  ppu.mainScreen = rnd(32);
  ppu.subScreen = rnd(32);
  Object.assign(ppu.colorMath, {
    layers: rnd(3) ? rnd(64) : 0,
    subtract: !!rnd(2),
    half: !!rnd(2),
    subScreen: !!rnd(2),
  });
  ppu.fixedColor = rnd(32768);
  ppu.brightness = rnd(4) ? 15 : rnd(16);
  ppu.forceBlank = !rnd(25);
  ppu.mosaicSize = rnd(3) ? 1 : 1 + rnd(16);
  Object.assign(ppu.mode7, {
    a: rnd(1024) - 512,
    b: rnd(512) - 256,
    c: rnd(512) - 256,
    d: rnd(1024) - 512,
    centerX: rnd(8192) - 4096,
    centerY: rnd(8192) - 4096,
    scrollX: rnd(8192) - 4096,
    scrollY: rnd(8192) - 4096,
    wrap: pick(['repeat', 'clear', 'tile0']),
    flipX: !rnd(4),
    flipY: !rnd(4),
  });
  const w = ppu.window;
  w.spans[0] = { left: rnd(256), right: rnd(256) };
  w.spans[1] = { left: rnd(256), right: rnd(256) };
  const useWindows = !rnd(2);
  for (let k = 0; k < 6; k++)
    w.layers[k] = useWindows
      ? lw()
      : { w1: false, w1Invert: false, w2: false, w2Invert: false, logic: 'or' };
  w.main = rnd(32);
  w.sub = rnd(32);
  w.clip = pick(['never', 'outside', 'inside', 'always']);
  w.prevent = pick(['never', 'outside', 'inside', 'always']);
  // HDMA: a few writes of every kind (mosaic layers keep their scroll: see SnesStage.ts).
  const writes = [];
  if (!o.noHdma)
    for (let line = rnd(30); line < H; line += 1 + rnd(40)) {
      const kind = rnd(8);
      if (kind === 0) {
        const bg = rnd(4);
        if (!ppu.bg[bg].mosaic || ppu.mosaicSize === 1)
          writes.push({ line, target: 'scroll', bg, x: rnd(2048) - 1024, y: rnd(2048) - 1024 });
      } else if (kind === 1) writes.push({ line, target: 'fixedColor', color: rnd(32768) });
      else if (kind === 2) writes.push({ line, target: 'brightness', value: rnd(16) });
      else if (kind === 3 && (ppu.mosaicSize === 1 || !ppu.bg[0].mosaic))
        writes.push({
          line,
          target: 'mode7',
          a: rnd(1024) - 512,
          b: rnd(512) - 256,
          c: rnd(512) - 256,
          d: rnd(1024) - 512,
        });
      else if (kind === 4)
        writes.push({ line, target: 'cgram', index: rnd(256), color: rnd(32768) });
      else if (kind === 5 && ppu.mosaicSize === 1)
        writes.push({ line, target: 'mainScreen', mask: rnd(32) });
      else if (kind === 6 && ppu.mosaicSize === 1)
        writes.push({ line, target: 'subScreen', mask: rnd(32) });
      else if (kind === 7)
        writes.push({ line, target: 'window', window: rnd(2), left: rnd(256), right: rnd(256) });
    }
  // Fidelity P1 (only with o.p1, so the cases above keep their random sequence): direct
  // color, EXTBG and HDMA mode / layer-address switches.
  if (o.p1) {
    ppu.directColor = !!rnd(2);
    ppu.extBg = !!rnd(2);
    for (let line = rnd(60); line < H; line += 1 + rnd(70)) {
      const at = writes.findIndex((w) => w.line > line);
      const w = rnd(2)
        ? {
            line,
            target: 'mode',
            mode: pick(o.p4 ? [0, 1, 5, 6, 7] : o.p3 ? [0, 1, 2, 3, 4, 7] : [0, 1, 3, 7]),
            bg3Priority: !!rnd(2),
          }
        : { line, target: 'bgRegs', bg: rnd(4), tilemap: rnd(32) * 0x400, chars: rnd(8) * 0x1000 };
      // Mode switches inside a mosaic block can differ (see SnesStage.ts): keep mosaic off.
      writes.splice(at < 0 ? writes.length : at, 0, w);
    }
    ppu.mosaicSize = 1;
    // P4: at least one switch into mode 5 or 6.
    if (o.p4 && !writes.some((w) => w.target === 'mode' && w.mode >= 5)) {
      const line = 20 + rnd(180),
        at = writes.findIndex((w) => w.line > line);
      writes.splice(at < 0 ? writes.length : at, 0, { line, target: 'mode', mode: 5 + rnd(2) });
    }
  }
  ppu.setHdma(writes);
}

function compare(snes, name) {
  const stage = new Stage(snes.width, snes.height);
  stage.begin();
  drawSnesTo(snes, stage);
  const got = stage.render().slice();
  const want = snes.render();
  if (fnv32(got) !== fnv32(want)) {
    let first = -1,
      n = 0;
    for (let i = 0; i < got.length; i += 4)
      if (got[i] !== want[i] || got[i + 1] !== want[i + 1] || got[i + 2] !== want[i + 2]) {
        if (first < 0) first = i / 4;
        n++;
      }
    const x = first % snes.width,
      y = Math.floor(first / snes.width);
    assert.fail(
      `${name}: ${n} pixels differ, first at (${x}, ${y}): ${Array.from(got.subarray(first * 4, first * 4 + 3))} vs ${Array.from(want.subarray(first * 4, first * 4 + 3))}`,
    );
  }
  checks++;
  // Asking for `colors` takes the renderer's pixel-by-pixel output, not its fast loops.
  const slow = new Uint8ClampedArray(want.length),
    colors = new Uint16Array(want.length / 4);
  snes.renderer.render(snes.ppu, slow, {
    ...snes.renderOptions,
    spriteLimit: snes.spriteLimit,
    spriteDropOrder: snes.spriteDropOrder,
    colors,
  });
  eq(fnv32(slow), fnv32(want), `${name}: fast and pixel-by-pixel output`);
  eq(snesStageDraw(snes).droppedSprites, snes.renderer.droppedSprites, `${name}: dropped sprites`);
  return stage;
}

// The translation keeps to the hardware rules of STYLE_SNES_STRICT (the ones past the look):
// what the console draws, the strict style allows.
const NEW_RULES = [
  'spritesPerFrame',
  'spriteSizes',
  'tileCount',
  'paletteBlock',
  'backgroundLayers',
  'effects',
];
function strict(con, name, skip = []) {
  const stage = new Stage(con.width, con.height, checkOnly(STYLE_SNES_STRICT));
  stage.begin();
  drawSnesTo(con, stage);
  eq(
    stage.violations.filter((v) => NEW_RULES.includes(v.rule) && !skip.includes(v.rule)),
    [],
    `${name}: STYLE_SNES_STRICT`,
  );
}

// ---- random states ----
for (const mode of [0, 1, 3, 7])
  for (let k = 0; k < 10; k++) {
    const snes = new SnesConsole();
    randomize(snes, { mode });
    snes.spriteLimit = [true, false, 5][k % 3];
    compare(snes, `mode ${mode} case ${k}`);
    strict(snes, `${'mode ' + mode} ${k}`);
  }
for (const [w, h] of [
  [398, 224],
  [640, 360],
]) {
  const snes = new SnesConsole({ width: w, height: h });
  for (let k = 0; k < 4; k++) {
    randomize(snes, { mode: [1, 7, 0, 3][k] });
    snes.spriteLimit = 60;
    compare(snes, `${w}x${h} case ${k}`);
  }
}

for (let k = 0; k < 16; k++) {
  const snes = k < 12 ? new SnesConsole() : new SnesConsole({ width: 398, height: 240 });
  randomize(snes, { mode: [0, 1, 3, 7][k & 3], p1: true });
  snes.spriteLimit = [true, false, 7][k % 3];
  compare(snes, `P1 case ${k}`);
  // Direct color parts and HDMA layer switches use more maps (see SnesStage.ts).
  strict(snes, `P1 ${k}`, ['backgroundLayers']);
}

// Fidelity P3: offset-per-tile (modes 2 and 4) as per-line planes; with p1 also HDMA mode
// switches into and out of them, and direct color on mode 4.
for (let k = 0; k < 12; k++) {
  const snes = k < 10 ? new SnesConsole() : new SnesConsole({ width: 398, height: 240 });
  randomize(snes, { mode: [2, 4][k & 1], p1: k >= 4, p3: true });
  snes.spriteLimit = [true, false, 7][k % 3];
  compare(snes, `P3 case ${k}`);
}

// Fidelity P4: modes 5 and 6 on a normal-width PPU (not hires), set directly and switched
// in and out by HDMA 'mode' writes: they compose in half-pixels, so the Stage takes the
// renderer's frame.
for (let k = 0; k < 12; k++) {
  const snes = new SnesConsole();
  randomize(snes, { mode: k < 4 ? 5 + (k & 1) : [5, 6, 1, 0][k & 3], p1: k >= 4, p4: true });
  snes.spriteLimit = [true, false, 7][k % 3];
  ok(
    snes.ppu.mode >= 5 || snes.ppu.hdma.some((w) => w.target === 'mode' && w.mode >= 5),
    `P4 case ${k} uses mode 5 or 6`,
  );
  compare(snes, `P4 case ${k}`);
  eq(snesStageDraw(snes).spriteFlags, snes.renderer.spriteFlags, `P4 case ${k}: flags`);
}

// Fidelity P2: the priority rotation (obj.firstSprite) and the hardware drop order, with
// the per-line flags equal in both.
for (let k = 0; k < 8; k++) {
  const snes = new SnesConsole();
  randomize(snes, { mode: [0, 1, 3, 7][k & 3], noHdma: true });
  snes.ppu.obj.firstSprite = rnd(128);
  snes.spriteDropOrder = k & 1 ? 'hardware' : 'rosie';
  snes.spriteLimit = [true, 9][k >> 2];
  compare(snes, `P2 case ${k}`);
  eq(snesStageDraw(snes).spriteFlags, snes.renderer.spriteFlags, `P2 case ${k}: flags`);
}

// ---- hidden layers, caching, options, errors ----
{
  const snes = new SnesConsole();
  randomize(snes, { mode: 1, noHdma: true });
  snes.renderOptions.hideLayers = 1 | 16;
  compare(snes, 'hideLayers');
  snes.renderOptions.hideLayers = 0;
  const stage = new Stage(256, 224);
  stage.begin();
  drawSnesTo(snes, stage);
  const maps = stage
    .frame()
    .commands.filter((c) => c.kind === 'tilemap')
    .map((c) => c.map);
  stage.begin();
  drawSnesTo(snes, stage);
  const again = stage
    .frame()
    .commands.filter((c) => c.kind === 'tilemap')
    .map((c) => c.map);
  ok(maps.length > 0 && maps.every((m, i) => m === again[i]), 'unchanged maps are kept');
  stage.begin();
  drawSnesTo(snes, stage, { layer: 100 });
  ok(stage.frame().commands.every((c) => c.layer >= 100 && c.layer <= 112));
  throws(() => drawSnesTo(snes, new Stage(256, 240)), /the Stage is 256x240, the PPU 256x224/);
}

console.log(`render2d snes: ${checks} checks`);
