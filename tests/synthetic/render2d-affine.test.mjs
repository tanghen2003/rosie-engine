// render2d Phase 10: affine tilemaps. The identity matrix draws like a plain tilemap;
// turned, scaled, flipped and per-row (perspective) maps match the SNES renderer's Mode 7
// pixel for pixel; then options, style rules and WebGL.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import { SnesConsole } from '@rosie-engine/snes';
import {
  Stage,
  StageGl,
  Image2d,
  IndexedImage,
  Palette,
  rgba,
  tileset,
  tileMap,
  tileAttr,
  planFrame,
  checkOnly,
  TILE_FRONT,
} from '@rosie-engine/render2d';
import { STYLE_NES } from '@rosie-engine/nes/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);

let seed = 5;
const rnd = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
const ID = { a: 256, b: 0, c: 0, d: 256 };

// ---- the identity matrix is a plain tilemap ----
{
  const art = new Image2d(32, 8);
  for (let i = 0; i < art.pixels.length; i++)
    art.pixels[i] = rnd(4) ? rgba(rnd(256), rnd(256), rnd(256), rnd(4) ? 255 : 100) : 0;
  const ts = tileset(art, 8);
  const map = tileMap(
    9,
    7,
    Array.from({ length: 63 }, () => rnd(5)),
    Array.from({ length: 63 }, () =>
      tileAttr({ flipX: !!rnd(2), flipY: !!rnd(2), front: !rnd(3) }),
    ),
  );
  for (const [scrollX, scrollY] of [
    [0, 0],
    [13, -7],
    [-100, 300],
  ]) {
    const a = new Stage(96, 64),
      b = new Stage(96, 64);
    a.begin(rgba(3, 3, 3));
    b.begin(rgba(3, 3, 3));
    a.tilemap(ts, map, { scrollX, scrollY, affine: { ...ID, centerX: 40, centerY: -9 } });
    b.tilemap(ts, map, { scrollX, scrollY });
    eq(fnv32(a.render()), fnv32(b.render()), `wrap, scroll ${scrollX},${scrollY}`);
    a.begin(rgba(3, 3, 3));
    b.begin(rgba(3, 3, 3));
    a.tilemap(ts, map, { scrollX, scrollY, affine: { ...ID, outside: 'clear' }, frontLayer: 2 });
    b.tilemap(ts, map, { scrollX, scrollY, wrap: false, frontLayer: 2 });
    eq(fnv32(a.render()), fnv32(b.render()), `clear, scroll ${scrollX},${scrollY}`);
  }
}

// ---- Mode 7: the SNES renderer and render2d from the same data ----
const expand5 = (v) => ((v & 31) << 3) | ((v & 31) >> 2);
const rgb555 = (c) => rgba(expand5(c), expand5(c >> 5), expand5(c >> 10));
function mode7Scene() {
  const snes = new SnesConsole();
  const ppu = snes.ppu;
  ppu.mode = 7;
  ppu.mainScreen = 1; // BG1
  for (let i = 0; i < 256; i++) ppu.cgram[i] = (i * 37 + (i << 6)) & 0x7fff;
  ppu.cgram[0] = 0x2108;
  // 32 tiles of pixels (high bytes), a 128x128 map of tile numbers (low bytes).
  for (let t = 0; t < 32; t++)
    for (let p = 0; p < 64; p++) {
      const v = p % 9 === 0 ? 0 : (t * 7 + p * 3) & 255;
      ppu.vram[t * 64 + p] = (ppu.vram[t * 64 + p] & 0xff) | (v << 8);
    }
  for (let i = 0; i < 128 * 128; i++)
    ppu.vram[i] = (ppu.vram[i] & 0xff00) | (((i >> 7) * 3 + (i & 127)) % 32);
  ppu.revisions.vram++;
  ppu.revisions.cgram++;
  // The same as render2d art: tiles as an indexed tileset, the map + 1 (0 is empty there).
  const tiles = new IndexedImage(8, 8 * 256, undefined, {
    palette: new Palette(Array.from({ length: 256 }, (_, i) => rgb555(ppu.cgram[i]))),
  });
  for (let t = 0; t < 256; t++)
    for (let p = 0; p < 64; p++) tiles.indices[t * 64 + p] = ppu.vram[t * 64 + p] >> 8;
  const map = tileMap(
    128,
    128,
    Array.from({ length: 128 * 128 }, (_, i) => (ppu.vram[i] & 0xff) + 1),
  );
  return { snes, ppu, ts: tileset(tiles, 8), map, backdrop: rgb555(ppu.cgram[0]) };
}
const s13 = (v) => ((v & 0x1fff) ^ 0x1000) - 0x1000;
const clip10 = (v) => (v & 0x2000 ? v | ~0x3ff : v & 0x3ff);
// render2d's options for a SNES Mode 7 setting: the scroll is the centre plus the
// register's 10-bit difference.
function affineFor(m, matrices) {
  const cx = s13(m.centerX),
    cy = s13(m.centerY);
  return {
    scrollX: cx + clip10(s13(m.scrollX) - cx),
    scrollY: cy + clip10(s13(m.scrollY) - cy),
    affine: {
      a: m.a,
      b: m.b,
      c: m.c,
      d: m.d,
      centerX: cx,
      centerY: cy,
      outside: m.wrap === 'repeat' ? 'wrap' : m.wrap === 'clear' ? 'clear' : 1,
      flipX: m.flipX,
      flipY: m.flipY,
      flipHeight: 256,
    },
    ...(matrices ? { affineLines: matrices } : {}),
  };
}
{
  const { snes, ppu, ts, map, backdrop } = mode7Scene();
  const cases = [
    { a: 256, b: 0, c: 0, d: 256, centerX: 0, centerY: 0, scrollX: 0, scrollY: 0, wrap: 'repeat' },
    {
      a: 181,
      b: -181,
      c: 181,
      d: 181,
      centerX: 128,
      centerY: 112,
      scrollX: 30,
      scrollY: 50,
      wrap: 'repeat',
    },
    {
      a: 400,
      b: 90,
      c: -60,
      d: 300,
      centerX: 500,
      centerY: 900,
      scrollX: 380,
      scrollY: 800,
      wrap: 'clear',
    },
    {
      a: -200,
      b: 33,
      c: 77,
      d: 120,
      centerX: -50,
      centerY: 4000,
      scrollX: 9000,
      scrollY: -3,
      wrap: 'tile0',
    },
    {
      a: 64,
      b: 0,
      c: 0,
      d: 64,
      centerX: 8191,
      centerY: 1,
      scrollX: 7,
      scrollY: 8,
      wrap: 'clear',
      flipX: true,
    },
    {
      a: 300,
      b: -20,
      c: 20,
      d: 300,
      centerX: 200,
      centerY: 200,
      scrollX: 100,
      scrollY: 100,
      wrap: 'repeat',
      flipY: true,
    },
  ];
  for (const [i, m] of cases.entries()) {
    Object.assign(ppu.mode7, { flipX: false, flipY: false, ...m });
    const s = new Stage(256, 224);
    s.begin(backdrop);
    s.tilemap(ts, map, affineFor(ppu.mode7));
    eq(fnv32(s.render()), fnv32(snes.render()), `Mode 7 case ${i}`);
  }
  // Perspective: a matrix per line through HDMA.
  Object.assign(ppu.mode7, {
    a: 256,
    b: 0,
    c: 0,
    d: 256,
    centerX: 128,
    centerY: 300,
    scrollX: 0,
    scrollY: 200,
    wrap: 'tile0',
    flipX: false,
    flipY: false,
  });
  const writes = [],
    rows = [];
  let cur = [256, 0, 0, 256];
  for (let y = 0; y < 224; y++) {
    if (y >= 40 && y % 2 === 0) {
      const k = Math.round(256 * (60 / (y - 20)));
      cur = [k, Math.round(k / 5), -Math.round(k / 7), k];
      writes.push({ line: y, target: 'mode7', a: cur[0], b: cur[1], c: cur[2], d: cur[3] });
    }
    rows.push(cur);
  }
  ppu.setHdma(writes);
  const s = new Stage(256, 224);
  s.begin(backdrop);
  s.tilemap(ts, map, affineFor(ppu.mode7, rows));
  eq(fnv32(s.render()), fnv32(snes.render()), 'Mode 7 with a matrix per line');
  ppu.setHdma([]);
}

// ---- options and errors ----
{
  const tiles = new IndexedImage(4, 8, undefined, {
    palette: new Palette([0, rgba(255, 0, 0), rgba(0, 0, 255)]),
  });
  tiles.indices.fill(1, 0, 16);
  tiles.indices.fill(2, 16);
  const ts = tileset(tiles, 4);
  const map = tileMap(2, 1, [1, 2], [0, TILE_FRONT]);
  const s = new Stage(16, 8);
  // A half-size map (a = d = 512) and an outside tile.
  s.begin(rgba(0, 0, 0));
  s.tilemap(ts, map, { affine: { a: 512, b: 0, c: 0, d: 512, outside: 2 }, paletteSize: 4 });
  const p = s.render();
  const at = (x, y) => Array.from(p.subarray((y * 16 + x) * 4, (y * 16 + x) * 4 + 3));
  eq(
    [at(0, 0), at(2, 0), at(4, 0), at(15, 7)],
    [
      [255, 0, 0],
      [0, 0, 255],
      [0, 0, 255],
      [0, 0, 255],
    ],
    '2x squeezed, then the outside tile',
  );
  // affineLines replaces the matrix per row; front cells keep their layer.
  s.begin(rgba(0, 0, 0));
  const lines = Array.from({ length: 8 }, (_, y) => (y < 4 ? [256, 0, 0, 256] : [128, 0, 0, 128]));
  s.tilemap(ts, map, { affine: { ...ID, outside: 'clear' }, affineLines: lines, frontLayer: 3 });
  eq(s.commands, 2);
  const q = s.render();
  eq(
    Array.from(q.subarray((5 * 16 + 9) * 4, (5 * 16 + 9) * 4 + 3)),
    [0, 0, 255],
    'row 5 at half size: x 9 is map x 4',
  );
  s.begin();
  throws(() => s.tilemap(ts, map, { affineLines: lines }), /affineLines needs the affine option/);
  throws(() => s.tilemap(ts, map, { affine: { ...ID, a: 40000 } }), /affine a/);
  throws(
    () => s.tilemap(ts, map, { affine: ID, affineLines: [[1, 2, 3, 4]] }),
    /affineLines: 1 matrices, one per row \(8\)/,
  );
  throws(
    () => s.tilemap(ts, map, { affine: ID, affineLines: Array(8).fill([0.5, 0, 0, 0]) }),
    /affine line 0/,
  );
  throws(() => s.tilemap(ts, map, { affine: { ...ID, outside: -1 } }), /affine outside tile/);
  throws(() => s.tilemap(ts, map, { affine: { ...ID, flipHeight: 0 } }), /affine flipHeight/);
}

// ---- style rules ----
{
  const art = new Image2d(8, 8, new Uint32Array(64).fill(rgba(9, 9, 9)));
  const map = tileMap(4, 4, new Array(16).fill(1));
  const check = new Stage(256, 240, checkOnly({ rotation: 'enforce', scale: 'enforce' }));
  check.begin();
  check.tilemap(tileset(art, 8), map, { affine: ID });
  eq(check.violations, [], 'the identity is neither');
  check.begin();
  check.tilemap(tileset(art, 8), map, { affine: { a: 256, b: 10, c: 0, d: 256 } });
  eq(
    check.violations.map((v) => v.rule),
    ['rotation'],
  );
  check.begin();
  check.tilemap(tileset(art, 8), map, {
    affine: ID,
    affineLines: Array.from({ length: 240 }, (_, y) =>
      y === 100 ? [300, 0, 0, 300] : [256, 0, 0, 256],
    ),
  });
  eq(
    check.violations.map((v) => v.rule),
    ['scale'],
    'one scaled row',
  );
  const strict = new Stage(64, 64, { rotation: 'enforce' });
  const plain = new Stage(64, 64);
  strict.begin();
  plain.begin();
  strict.tilemap(tileset(art, 8), map, { affine: { a: 181, b: 181, c: -181, d: 181 }, scrollX: 3 });
  plain.tilemap(tileset(art, 8), map, { scrollX: 3 });
  eq(fnv32(strict.render()), fnv32(plain.render()), 'enforced: drawn unturned');
  // Colour rules check every cell of a turned map.
  const pal = new Palette(new Array(16).fill(rgba(1, 1, 1)));
  const idx = new IndexedImage(16, 8, undefined, { palette: pal });
  idx.set(9, 0, 7);
  const m2 = tileMap(4, 4, new Array(16).fill(1));
  m2.tiles[15] = 2;
  const nes = new Stage(256, 240, checkOnly(STYLE_NES));
  nes.begin();
  nes.tilemap(tileset(idx, 8), m2, {
    affine: { ...ID, outside: 'clear' },
    scrollX: -200,
    paletteSize: 4,
  });
  const cpt = (st) => st.violations.filter((v) => v.rule === 'colorsPerTile').map((v) => v.count);
  eq(cpt(nes), [1], 'even off screen');
  const huge = tileMap(300, 300);
  nes.begin();
  nes.tilemap(tileset(idx, 8), huge, { affine: ID, paletteSize: 4 });
  eq(cpt(nes), [], 'maps past 65536 cells are not scanned');
}

// ---- WebGL ----
function fakeGl() {
  const calls = [];
  return new Proxy(
    {
      calls,
      drawingBufferWidth: 64,
      drawingBufferHeight: 64,
      createShader: () => ({}),
      createProgram: () => ({}),
      createBuffer: () => ({}),
      createVertexArray: () => ({}),
      createTexture: () => ({}),
      createFramebuffer: () => ({}),
      canvas: new EventTarget(),
      isContextLost: () => false,
      getShaderParameter: () => true,
      getProgramParameter: () => true,
      getUniformLocation: (_, name) => ({ name }),
      getParameter: () => 4096,
    },
    {
      get(t, k) {
        if (k in t) return t[k];
        if (typeof k === 'string' && /^[A-Z_0-9]+$/.test(k)) return `GL_${k}`;
        return (...args) => calls.push([k, ...args]);
      },
    },
  );
}
{
  const art = new Image2d(8, 8, new Uint32Array(64).fill(rgba(9, 9, 9)));
  const map = tileMap(4, 4, new Array(16).fill(1));
  const s = new Stage(64, 64);
  s.begin();
  s.tilemap(tileset(art, 8), map, {
    affine: { a: 200, b: 1, c: 2, d: 300, centerX: 5, centerY: 6, outside: 3, flipX: true },
    affineLines: Array.from({ length: 64 }, (_, y) => [256 + y, 0, 0, 256]),
  });
  ok(!s.frame().software);
  const gl = fakeGl();
  new StageGl(gl).draw(s);
  const call = (name, u) => gl.calls.find((c) => c[0] === name && c[1]?.name === u);
  eq(call('uniform4i', 'mat').slice(2), [200, 1, 2, 300]);
  eq(call('uniform2i', 'center').slice(2), [5, 6]);
  eq(call('uniform2i', 'aflip').slice(2), [1, 0]);
  eq(
    [
      call('uniform1i', 'outside')[2],
      call('uniform1i', 'useRows')[2],
      call('uniform1i', 'flipH')[2],
    ],
    [3, 1, 64],
  );
  const rowsTex = gl.calls.find((c) => c[0] === 'texImage2D' && c[3] === 'GL_RGBA32I');
  eq([rowsTex[4], rowsTex[5], rowsTex[9][4], rowsTex[9][8]], [1, 64, 257, 258], 'a matrix per row');
  // Products past 32 bits: the frame goes to the software renderer.
  s.begin();
  s.tilemap(tileset(art, 8), map, { affine: { ...ID, centerX: 100000 } });
  ok(s.frame().software);
  s.begin();
  s.tilemap(tileset(art, 8), map, { affine: ID, lineScrollX: new Array(64).fill(50000) });
  ok(s.frame().software);
  s.begin();
  s.tilemap(tileset(art, 8), map, { affine: ID });
  eq(planFrame(s.frame())[0].command.affine.outside, -1);
}

console.log(`render2d affine: ${checks} checks`);
