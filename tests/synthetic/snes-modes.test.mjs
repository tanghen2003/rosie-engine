// Synthetic tests for the SNES fidelity features (docs/PLAN-snes-fidelity.md): direct color,
// EXTBG, HDMA mode and layer-address switches; each checked against SnesRenderer's colors
// and against the render2d translation (drawSnesTo). Tiles and colors are made up.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import {
  SnesConsole,
  VirtualSnesPpu,
  SnesRenderer,
  LAYER,
  encodeTile,
  mapEntry,
  mode7Words,
} from '@rosie-engine/snes';
import { drawSnesTo } from '@rosie-engine/snes/render2d';
import { Stage } from '@rosie-engine/render2d';

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};
const throws = (fn, re, msg) => {
  assert.throws(fn, re, msg);
  checks++;
};
const solid = (c) => new Array(64).fill(c);

// The BGR555 color of every pixel of a frame.
function colors(ppu) {
  const out = new Uint8ClampedArray(ppu.width * ppu.height * 4);
  const c = new Uint16Array(ppu.width * ppu.height);
  new SnesRenderer().render(ppu, out, { colors: c });
  return c;
}
// drawSnesTo against snes.render(), pixel for pixel.
function sameAsStage(snes, name) {
  const stage = new Stage(snes.width, snes.height);
  stage.begin();
  drawSnesTo(snes, stage);
  eq(fnv32(stage.render()), fnv32(snes.render()), `${name}: render2d matches`);
}
// Direct color, written out from the hardware description: bbgggrrr + palette bits ppp.
const direct = (v, p) =>
  ((v & 7) << 2) |
  ((p & 1) << 1) |
  (((((v >> 3) & 7) << 2) | (((p >> 1) & 1) << 1)) << 5) |
  ((((v >> 6) << 3) | (((p >> 2) & 1) << 2)) << 10);
const sat = (a, b) =>
  Math.min(31, (a & 31) + (b & 31)) |
  (Math.min(31, ((a >> 5) & 31) + ((b >> 5) & 31)) << 5) |
  (Math.min(31, ((a >> 10) & 31) + ((b >> 10) & 31)) << 10);

// ---- direct color, mode 3 ----
const VALUES = [0x01, 0x3f, 0xc0, 0xff, 0x5a];
function mode3(snes, palettes) {
  const p = snes.ppu;
  p.mode = 3;
  p.bg[0].tilemap = 0x0000;
  p.bg[0].chars = 0x1000;
  p.mainScreen = LAYER.BG1;
  // Tiles 1..5: one value each; column k shows tile k + 1 with palette bits palettes[k].
  VALUES.forEach((v, k) => p.writeVram(0x1000 + (k + 1) * 32, encodeTile(solid(v), 8)));
  palettes.forEach((pal, k) => p.setMapEntry(0, k, 0, mapEntry(k + 1, { palette: pal })));
  for (let i = 0; i < 256; i++) p.cgram[i] = (i * 97) & 0x7fff;
  p.revisions.cgram++;
}
{
  const snes = new SnesConsole();
  const pals = [0, 1, 2, 4, 7];
  mode3(snes, pals);
  const off = colors(snes.ppu);
  VALUES.forEach((v, k) => eq(off[k * 8], snes.ppu.cgram[v], `CGRAM color ${v}`));
  sameAsStage(snes, 'mode 3, direct off');
  snes.ppu.directColor = true;
  const on = colors(snes.ppu);
  VALUES.forEach((v, k) => eq(on[k * 8], direct(v, pals[k]), `direct ${v} palette ${pals[k]}`));
  eq(on[5 * 8], snes.ppu.cgram[0], 'pixel 0 stays transparent (backdrop)');
  sameAsStage(snes, 'mode 3, direct on');
  // Color math works on the direct color.
  snes.ppu.colorMath.layers = LAYER.BG1;
  snes.ppu.fixedColor = 0x0421;
  const math = colors(snes.ppu);
  VALUES.forEach((v, k) => eq(math[k * 8], sat(direct(v, pals[k]), 0x0421), `math on ${v}`));
  sameAsStage(snes, 'mode 3, direct + math');
  // Direct color on the sub screen, added to the main screen's backdrop.
  snes.ppu.mainScreen = 0;
  snes.ppu.subScreen = LAYER.BG1;
  Object.assign(snes.ppu.colorMath, { layers: LAYER.BACKDROP, subScreen: true });
  const sub = colors(snes.ppu);
  VALUES.forEach((v, k) => eq(sub[k * 8], sat(snes.ppu.cgram[0], direct(v, pals[k])), `sub ${v}`));
  sameAsStage(snes, 'mode 3, direct on the sub screen');
  // Mode 1 has no 8bpp layer: direct color changes nothing.
  snes.ppu.mode = 1;
  const before = colors(snes.ppu);
  snes.ppu.directColor = false;
  eq(colors(snes.ppu), before, 'mode 1 ignores direct color');
}

// ---- direct color, Mode 7 ----
function mode7(snes) {
  const p = snes.ppu;
  p.mode = 7;
  p.mainScreen = LAYER.BG1;
  // Tile t's pixels are all value t * 37 + 1 (bit 7 set for some); the map shows tile
  // (column + row) & 7 in each 8x8 cell.
  const map = new Array(128 * 128).fill(0).map((_, i) => ((i & 127) + (i >> 7)) & 7);
  const pixels = [];
  for (let t = 0; t < 8; t++) pixels.push(...solid((t * 37 + 1) & 0xff));
  p.writeVram(0, mode7Words(map, pixels));
  for (let i = 0; i < 256; i++) p.cgram[i] = (i * 131 + 7) & 0x7fff;
  p.revisions.cgram++;
}
{
  const snes = new SnesConsole();
  mode7(snes);
  snes.ppu.directColor = true;
  const c = colors(snes.ppu);
  for (let t = 0; t < 8; t++) eq(c[t * 8], direct((t * 37 + 1) & 0xff, 0), `Mode 7 direct ${t}`);
  sameAsStage(snes, 'Mode 7 direct');
}

// ---- EXTBG ----
{
  const snes = new SnesConsole();
  mode7(snes);
  const p = snes.ppu;
  const value = (t) => (t * 37 + 1) & 0xff;
  // Without EXTBG, BG2 does not exist in Mode 7.
  p.mainScreen = LAYER.BG2;
  const none = colors(p);
  eq(none[0], p.cgram[0], 'no BG2 in Mode 7 without EXTBG');
  p.extBg = true;
  const ext = colors(p);
  for (let t = 0; t < 8; t++)
    eq(ext[t * 8], value(t) & 0x7f ? p.cgram[value(t) & 0x7f] : p.cgram[0], `EXTBG color ${t}`);
  sameAsStage(snes, 'EXTBG');
  // BG2H (bit 7 set) is in front of BG1; BG1 is in front of BG2L.
  p.mainScreen = LAYER.BG1 | LAYER.BG2;
  const both = colors(p);
  for (let t = 0; t < 8; t++) {
    const v = value(t);
    eq(both[t * 8], v & 0x80 ? p.cgram[v & 0x7f] : p.cgram[v], `BG2H over BG1 over BG2L ${t}`);
  }
  sameAsStage(snes, 'EXTBG with BG1');
  // Sprites: a priority-1 sprite is behind BG2H and in front of BG1 and BG2L.
  p.obj.chars = 0x6000;
  p.writeVram(0x6000 + 16, encodeTile(solid(3), 4));
  p.mainScreen = LAYER.BG1 | LAYER.BG2 | LAYER.OBJ;
  const sprites = [];
  for (let t = 0; t < 8; t++) sprites.push({ x: t * 8, y: 0, tile: 1, priority: 1 });
  p.setSprites(sprites);
  const withObj = colors(p);
  for (let t = 0; t < 8; t++) {
    const v = value(t);
    eq(withObj[256 + t * 8], v & 0x80 ? p.cgram[v & 0x7f] : p.cgram[128 + 3], `OBJ1 ${t}`);
  }
  sameAsStage(snes, 'EXTBG with sprites');
  // BG2's own mosaic flag.
  p.bg[1].mosaic = true;
  p.mosaicSize = 4;
  p.mode7.a = 200;
  sameAsStage(snes, 'EXTBG mosaic');
}

// ---- HDMA mode and layer-address switches ----
function randomVram(p, seed) {
  let s = seed;
  const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) >> 16;
  for (let i = 0; i < p.vram.length; i++) p.vram[i] = rnd() & 3 ? rnd() : 0;
  for (let i = 0; i < 256; i++) p.cgram[i] = rnd() & 0x7fff;
  p.revisions.vram++;
  p.revisions.cgram++;
}
const rowsOf = (c, y0, y1) => Array.from(c.subarray(y0 * 256, y1 * 256));
{
  const snes = new SnesConsole();
  const p = snes.ppu;
  randomVram(p, 5);
  p.mainScreen = LAYER.BG1 | LAYER.BG2 | LAYER.BG3 | LAYER.OBJ;
  p.bg.forEach((l, i) => Object.assign(l, { tilemap: 0x6000 + i * 0x400, chars: i * 0x2000 }));
  p.mode7.a = 300;
  // Reference frames: the whole picture in one mode.
  p.mode = 7;
  const m7 = colors(p);
  p.mode = 1;
  p.bg3Priority = true;
  const m1 = colors(p);
  // Mode 7 above line 150, mode 1 (with BG3 priority) below.
  p.mode = 7;
  p.bg3Priority = false;
  p.setHdma([{ line: 150, target: 'mode', mode: 1, bg3Priority: true }]);
  const split = colors(p);
  eq(rowsOf(split, 0, 150), rowsOf(m7, 0, 150), 'Mode 7 rows above the switch');
  eq(rowsOf(split, 150, 224), rowsOf(m1, 150, 224), 'mode 1 rows below it');
  sameAsStage(snes, 'HDMA mode switch');
  // A status bar with its own tilemap and tiles.
  p.mode = 1;
  p.bg3Priority = false;
  p.setHdma([]);
  const top = colors(p);
  p.bg[0].tilemap = 0x7800;
  p.bg[0].chars = 0x4000;
  const bar = colors(p);
  p.bg[0].tilemap = 0x6000;
  p.bg[0].chars = 0;
  p.setHdma([{ line: 192, target: 'bgRegs', bg: 0, tilemap: 0x7800, chars: 0x4000 }]);
  const both = colors(p);
  eq(rowsOf(both, 0, 192), rowsOf(top, 0, 192), 'rows above the bar');
  eq(rowsOf(both, 192, 224), rowsOf(bar, 192, 224), 'the bar');
  sameAsStage(snes, 'HDMA bgRegs');
  // Several switches, back and forth, with direct color on the mode 3 part.
  p.directColor = true;
  p.setHdma([
    { line: 40, target: 'mode', mode: 3 },
    { line: 90, target: 'mode', mode: 0 },
    { line: 90, target: 'bgRegs', bg: 1, tilemap: 0x7c00 },
    { line: 160, target: 'mode', mode: 7 },
    { line: 200, target: 'mode', mode: 1 },
  ]);
  sameAsStage(snes, 'several switches');
  p.directColor = false;
  // The registers themselves are not changed by HDMA.
  eq([p.mode, p.bg[0].tilemap], [1, 0x6000], 'PPU registers untouched');
  throws(() => p.setHdma([{ line: 0, target: 'mode', mode: 2 }]), /BG mode 2/);
  throws(
    () => p.setHdma([{ line: 0, target: 'bgRegs', bg: 0, tilemap: 0x8000 }]),
    /tilemap address/,
  );
  throws(() => p.setHdma([{ line: 0, target: 'bgRegs', bg: 4 }]), /BG 4/);
  throws(
    () => p.setHdma([{ line: 0, target: 'bgRegs', bg: 0, tilemap: 0x7a00 }]),
    /tilemap address 31232 is not a multiple of 1024/,
  );
  throws(
    () => p.setHdma([{ line: 0, target: 'bgRegs', bg: 0, chars: 0x800 }]),
    /tile address 2048 is not a multiple of 4096/,
  );
}

// ---- snapshots ----
{
  const ppu = new VirtualSnesPpu();
  const keys = Object.keys(ppu.snapshot());
  eq(
    keys,
    [
      'vram',
      'cgram',
      'oam',
      'mode',
      'bg3Priority',
      'bg',
      'obj',
      'mainScreen',
      'subScreen',
      'colorMath',
      'fixedColor',
      'brightness',
      'forceBlank',
      'mosaicSize',
      'mode7',
      'hdma',
    ],
    'a default snapshot has only the old fields',
  );
  ppu.directColor = true;
  ppu.extBg = true;
  ppu.setHdma([{ line: 3, target: 'mode', mode: 7 }]);
  const s = ppu.snapshot();
  eq([s.directColor, s.extBg], [true, true]);
  const back = new VirtualSnesPpu();
  back.restore(JSON.parse(JSON.stringify(s)));
  eq([back.directColor, back.extBg, back.hdma], [true, true, s.hdma], 'restored');
  back.restore(new VirtualSnesPpu().snapshot());
  eq([back.directColor, back.extBg], [false, false], 'old snapshots mean off');
}

console.log(`PASS snes modes (${checks} checks)`);
