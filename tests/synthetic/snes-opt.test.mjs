// Synthetic tests for offset-per-tile (BG modes 2 and 4, fidelity P3): hand-worked cases
// (one column, BG1 or BG2 only, the leftmost column, fine scroll kept, vertical scroll
// replaced, BG3's scroll moving the table, mode 4's bit 15, HDMA scroll), the helpers
// optEntry / writeOffsetColumns, and a slow per-pixel reference written from the public
// description, compared with the renderer on random states. Tiles are made up.
import assert from 'node:assert/strict';
import {
  SnesConsole,
  LAYER,
  encodeTile,
  mapEntry,
  tilePixel,
  optEntry,
  writeOffsetColumns,
} from '@rosie-engine/snes';

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};
const throws = (fn, re, msg) => {
  assert.throws(fn, re, msg);
  checks++;
};

const W = 256,
  H = 224;
const colors = new Uint16Array(W * H);
const MAP1 = 0x1000,
  MAP2 = 0x1800,
  MAP3 = 0x3000,
  CHARS = 0x4000,
  CHARS8 = 0x6000;

// BG1 / BG2: map column c shows tile 1 + c % 15 (solid color 1 + c % 15) with palette
// r % 8 on map row r, so a pixel's CGRAM index says which map cell it came from. CGRAM
// entry n holds n.
function setup(mode) {
  const c = new SnesConsole();
  const p = c.ppu;
  p.mode = mode;
  for (let k = 1; k < 16; k++) p.writeVram(CHARS + k * 16, encodeTile(new Array(64).fill(k), 4));
  for (let k = 1; k < 4; k++)
    p.writeVram(CHARS8 + 0x1000 + k * 8, encodeTile(new Array(64).fill(k), 2));
  for (const [l, map] of [
    [0, MAP1],
    [1, MAP2],
  ]) {
    const layer = p.bg[l];
    layer.tilemap = map;
    layer.chars = mode === 4 && l === 1 ? CHARS8 + 0x1000 : CHARS;
    const kinds = mode === 4 && l === 1 ? 3 : 15;
    for (let r = 0; r < 32; r++)
      for (let col = 0; col < 32; col++)
        p.setMapEntry(l, col, r, mapEntry(1 + (col % kinds), { palette: r % 8 }));
  }
  p.bg[2].tilemap = MAP3;
  for (let n = 1; n < 256; n++) p.cgram[n] = n;
  p.revisions.cgram++;
  p.mainScreen = LAYER.BG1;
  return c;
}
function frame(c) {
  c.renderer.render(c.ppu, c.frame, { colors });
  return (x, y) => colors[y * W + x];
}
// The map cell a pixel came from: [column % 15, row % 8].
const cell = (v) => [((v & 15) - 1 + 15) % 15, v >> 4];
const row8 = (at, y) => Array.from({ length: 8 }, (_, i) => cell(at(i, y)));
const span = (at, x0, x1, y) => Array.from({ length: x1 - x0 }, (_, i) => cell(at(x0 + i, y)));

// ---- with an empty table, mode 2 is plain scrolling ----
{
  const c = setup(2);
  c.ppu.bg[0].scrollX = 11;
  c.ppu.bg[0].scrollY = 3;
  const at = frame(c);
  eq(cell(at(0, 0)), [1, 0], 'x 0 is map x 11: column 1');
  eq(cell(at(5, 5)), [2, 1], 'x 5 is map x 16: column 2; y 5 is map y 8: row 1');
}

// ---- one column, horizontal ----
{
  const c = setup(2);
  const p = c.ppu;
  p.setMapEntry(2, 2, 0, optEntry({ x: 40, bg2: false })); // table entry 2 = screen column 3
  let at = frame(c);
  eq(span(at, 16, 24, 0), new Array(8).fill([2, 0]), 'column 2 unchanged');
  eq(span(at, 24, 32, 0), new Array(8).fill([8, 0]), 'column 3 shows map column 3 + 5');
  eq(span(at, 32, 40, 0), new Array(8).fill([4, 0]), 'column 4 unchanged');
  // Fine scroll is kept: with scrollX 3 the columns start at x 5, 13, 21, ...
  p.bg[0].scrollX = 3;
  p.setMapEntry(2, 2, 0, 0);
  p.setMapEntry(2, 1, 0, optEntry({ x: 43 })); // low 3 bits of the entry are ignored
  at = frame(c);
  eq(span(at, 13, 21, 0), new Array(8).fill([7, 0]), 'x 13-20 read map x 56-63');
  eq(
    [cell(at(12, 0)), cell(at(21, 0))],
    [
      [1, 0],
      [3, 0],
    ],
    'neighbours unchanged',
  );
  // BG2 is left alone by a BG1-only entry, and the reverse.
  p.mainScreen = LAYER.BG2;
  p.bg[1].scrollX = 3;
  at = frame(c);
  eq(cell(at(15, 0)), [7, 0], 'the entry above applies to both layers');
  p.setMapEntry(2, 1, 0, optEntry({ x: 40, bg2: false }));
  eq(cell(frame(c)(15, 0)), [2, 0], 'bg2: false leaves BG2 alone');
  p.setMapEntry(2, 1, 0, optEntry({ x: 40, bg1: false }));
  eq(cell(frame(c)(15, 0)), [7, 0]);
  p.mainScreen = LAYER.BG1;
  eq(cell(frame(c)(15, 0)), [2, 0], 'bg1: false leaves BG1 alone');
}

// ---- the leftmost column never takes an offset ----
{
  const c = setup(2);
  const p = c.ppu;
  p.bg[0].scrollX = 5;
  for (let n = 0; n < 33; n++) p.setMapEntry(2, n, 0, optEntry({ x: 80 }));
  const at = frame(c);
  eq(span(at, 0, 3, 0), new Array(3).fill([0, 0]), 'x 0-2 (map x 5-7) as scrolled');
  eq(cell(at(3, 0)), [11, 0], 'x 3 is column 1: map x 3 + 5 + 80 = 88');
  eq(
    cell(at(255, 0)),
    [(((255 + 85) % 256) >> 3) % 15, 0],
    'x 255 reads map x 340, wrapped at 256',
  );
}

// ---- vertical offsets replace the whole vertical scroll ----
{
  const c = setup(2);
  const p = c.ppu;
  p.bg[0].scrollY = 5;
  p.bg[0].scrollX = 0;
  p.setMapEntry(2, 1, 1, optEntry({ y: 16 })); // row below: vertical, screen column 2
  const at = frame(c);
  eq(cell(at(16, 0)), [2, 2], 'column 2 on line 0 reads map y 16');
  eq(cell(at(16, 3)), [2, 2], 'line 3: map y 19 (the 5 is gone)');
  eq(cell(at(16, 8)), [2, 3]);
  eq(
    [cell(at(8, 0)), cell(at(24, 3))],
    [
      [1, 0],
      [3, 1],
    ],
    'other columns keep scroll 5',
  );
  // A horizontal and a vertical offset on one column.
  p.setMapEntry(2, 1, 0, optEntry({ x: 64 }));
  eq(cell(frame(c)(16, 0)), [10, 2]);
}

// ---- BG3's scroll picks the part of the table ----
{
  const c = setup(2);
  const p = c.ppu;
  p.setMapEntry(2, 4, 2, optEntry({ x: 112 }));
  eq(cell(frame(c)(8, 0)), [1, 0], 'not read at BG3 scroll 0');
  p.bg[2].scrollX = 35; // bits 0-2 ignored: entry 4 for screen column 1
  p.bg[2].scrollY = 16; // rows 2 (horizontal) and 3 (vertical)
  eq(cell(frame(c)(8, 0)), [0, 0], 'read from column 4, row 2: map x 120');
}

// ---- mode 4: one entry, bit 15 picks vertical ----
{
  const c = setup(4);
  const p = c.ppu;
  p.mainScreen = LAYER.BG2; // 2bpp: color 1 + column % 3, palette row % 8
  const cell2 = (v) => [(v & 3) - 1, v >> 2];
  p.setMapEntry(2, 0, 0, optEntry({ x: 8 }));
  p.setMapEntry(2, 1, 0, optEntry({ y: 24 }));
  p.setMapEntry(2, 2, 1, optEntry({ y: 24 })); // mode 4 reads one row only
  const at = frame(c);
  eq(cell2(at(8, 0)), [(1 + 1) % 3, 0], 'column 1: horizontal, map column 2');
  eq(cell2(at(16, 0)), [2 % 3, 3], 'column 2: vertical, map row 3');
  eq(cell2(at(24, 0)), [3 % 3, 0], 'column 3: the second row is not read');
}

// ---- HDMA scroll of BG1 changes only the fine bits where an entry applies ----
{
  const c = setup(2);
  const p = c.ppu;
  p.setMapEntry(2, 0, 0, optEntry({ x: 40 }));
  p.setHdma([{ line: 4, target: 'scroll', bg: 0, x: 2, y: 0 }]);
  const at = frame(c);
  eq(span(at, 8, 16, 0), new Array(8).fill([6, 0]), 'line 0: column 1 at map x 48');
  // Line 4: scroll 2, columns start at x 6; column 1 (x 6-13) reads x + 2 + 40.
  eq(span(at, 6, 14, 4), new Array(8).fill([6, 0]));
  eq(cell(at(5, 4)), [0, 0], 'column 0 at scroll 2');
}

// ---- writeOffsetColumns and optEntry ----
{
  eq(optEntry({ x: 0x3ff }), 0x6000 | 0x3f8);
  eq(optEntry({ y: 0x7ff, bg2: false }), 0x2000 | 0x8000 | 0x3ff);
  throws(() => optEntry({}), /takes x or y/);
  throws(() => optEntry({ x: 1, y: 1 }), /takes x or y/);
  throws(() => optEntry({ x: 1.5 }), /offset 1.5/);
  const c = setup(2);
  const p = c.ppu;
  p.bg[0].scrollY = 7;
  p.bg[2].scrollX = 16;
  p.bg[2].scrollY = 8;
  const cols = [];
  cols[3] = { x: 16 };
  cols[5] = { y: 32 };
  cols[6] = { x: 8, y: 8 };
  writeOffsetColumns(p, cols, { bg2: false });
  eq(
    p.vram[MAP3 + 32 + 2 + 2],
    optEntry({ x: 16, bg2: false }),
    'entry 2 of the table at BG3 x 16',
  );
  let at = frame(c);
  eq(cell(at(24, 0)), [5, 0], 'column 3 moved 2 columns');
  eq(cell(at(40, 0)), [5, 4], 'column 5 at map y 32');
  eq(cell(at(48, 0)), [7, 1], 'column 6: both');
  eq(cell(at(56, 0)), [7, 0], 'column 7 untouched');
  writeOffsetColumns(p, [undefined, {}, {}, {}, {}, {}, {}]);
  at = frame(c);
  eq(cell(at(24, 0)), [3, 0], 'cleared');
  throws(() => writeOffsetColumns(p, [{ x: 8 }]), /column 0 takes no offset/);
  p.bg[2].bigTiles = true;
  throws(() => writeOffsetColumns(p, []), /mode 2 needs 8x8 tiles/);
  p.mode = 4;
  throws(() => writeOffsetColumns(p, [, { x: 1, y: 1 }]), /mode 4: column 1 takes x or y/);
  writeOffsetColumns(p, [, { y: 40 }]);
  p.mode = 1;
  throws(() => writeOffsetColumns(p, []), /BG mode 1 has no offset-per-tile/);
}

// ---- the renderer against a per-pixel reference, random states ----
let seed = 99;
const rnd = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
const MAP_SIZES = [
  [32, 32],
  [64, 32],
  [32, 64],
  [64, 64],
];
function mapAddr(layer, col, row) {
  const [cols, rows] = MAP_SIZES[layer.mapSize];
  const cx = col & (cols - 1),
    cy = row & (rows - 1);
  return (
    (layer.tilemap + ((cy >> 5) * (cols >> 5) + (cx >> 5)) * 0x400 + (cy & 31) * 32 + (cx & 31)) &
    0x7fff
  );
}
// The color index BG l shows at (x, y), straight from the description.
function reference(p, l, x, y) {
  const L = p.bg[l],
    T = p.bg[2],
    vram = p.vram;
  const bpp = p.mode === 2 ? 4 : l === 0 ? 8 : 2;
  let hs = L.scrollX,
    vs = L.scrollY;
  const n = (x + (hs & 7)) >> 3;
  if (n >= 1) {
    const ts = T.bigTiles ? 16 : 8;
    const at = (px, py) =>
      vram[mapAddr(T, Math.floor((px & 0xffff) / ts), Math.floor((py & 0xffff) / ts))];
    const px = (n - 1) * 8 + (T.scrollX & ~7);
    const h = at(px, T.scrollY),
      v = at(px, T.scrollY + 8);
    const bit = l === 0 ? 0x2000 : 0x4000;
    if (p.mode === 4) {
      if (h & bit) {
        if (h & 0x8000) vs = h & 0x3ff;
        else hs = (h & 0x3f8) | (hs & 7);
      }
    } else {
      if (h & bit) hs = (h & 0x3f8) | (hs & 7);
      if (v & bit) vs = v & 0x3ff;
    }
  }
  const ts = L.bigTiles ? 16 : 8;
  const [cols, rows] = MAP_SIZES[L.mapSize];
  const wx = (((x + hs) % (cols * ts)) + cols * ts) % (cols * ts),
    wy = (((y + vs) % (rows * ts)) + rows * ts) % (rows * ts);
  const e = vram[mapAddr(L, Math.floor(wx / ts), Math.floor(wy / ts))];
  let fx = wx % ts,
    fy = wy % ts;
  if (e & 0x4000) fx = ts - 1 - fx;
  if (e & 0x8000) fy = ts - 1 - fy;
  const tile = ((e & 0x3ff) + (fx >> 3) + (fy >> 3) * 16) & 0x3ff;
  const c = tilePixel(vram, (L.chars + tile * bpp * 4) & 0x7fff, bpp, fx, fy);
  if (!c) return 0;
  return bpp === 8 ? c : ((e >> 10) & 7) * (bpp === 2 ? 4 : 16) + c;
}
for (let k = 0; k < 24; k++) {
  const c = new SnesConsole();
  const p = c.ppu;
  for (let i = 0; i < p.vram.length; i++) p.vram[i] = rnd(3) ? rnd(65536) : 0;
  for (let n = 0; n < 256; n++) p.cgram[n] = n;
  p.revisions.vram++;
  p.revisions.cgram++;
  p.mode = k & 1 ? 4 : 2;
  for (const l of [0, 1, 2]) {
    const L = p.bg[l];
    L.tilemap = rnd(32) * 0x400;
    L.chars = rnd(4) * 0x2000;
    L.mapSize = rnd(4);
    L.bigTiles = !!rnd(2);
    L.scrollX = rnd(1024);
    L.scrollY = rnd(1024);
  }
  for (const l of [0, 1]) {
    p.mainScreen = 1 << l;
    const at = frame(c);
    let bad = null;
    for (let y = 0; y < H && !bad; y += 3)
      for (let x = 0; x < W; x++)
        if (at(x, y) !== reference(p, l, x, y)) {
          bad = `(${x}, ${y}): ${at(x, y)} vs ${reference(p, l, x, y)}`;
          break;
        }
    eq(bad, null, `random case ${k}, BG${l + 1}, mode ${p.mode}`);
  }
}

console.log(`PASS snes offset-per-tile (${checks} checks)`);
