// One scanline of the backgrounds, as CGRAM indices (0 = transparent) and tile priority
// bits in per-layer line buffers. Used by SnesRenderer; the render2d translation can use
// the same functions for modes it draws line by line.
import {
  VirtualSnesPpu,
  SNES_MAX_WIDTH,
  mapEntries,
  layerMapAddress,
  Mode7Regs,
  BgLayer,
  BgMode,
} from './VirtualSnesPpu.js';
import { LineRegs } from './SnesLineRegs.js';

// Per BG (0..3): CGRAM index (0 = transparent) and the tile priority bit, per pixel; for
// BG1 also the tilemap entry's palette bits, which direct color needs on 8bpp tiles.
type BgLineBuffers = { index: Uint8Array[]; prio: Uint8Array[]; pal: Uint8Array };
const newBgLineBuffers = (width = SNES_MAX_WIDTH): BgLineBuffers => ({
  index: [0, 1, 2, 3].map(() => new Uint8Array(width)),
  prio: [0, 1, 2, 3].map(() => new Uint8Array(width)),
  pal: new Uint8Array(width),
});

// Mode 7 coordinates are 13-bit signed; the scroll minus center term is 10-bit signed.
const s13 = (v: number) => ((v & 0x1fff) ^ 0x1000) - 0x1000;
const clip10 = (v: number) => (v & 0x2000 ? v | ~0x3ff : v & 0x3ff);

// Draws line y of each shown background into its line buffers, then applies mosaic. In
// the hi-res modes (5, 6) the buffers get 2 * width half-pixels.
function drawBgLine(
  ppu: VirtualSnesPpu,
  y: number,
  shown: number,
  bpp: readonly number[],
  mosaic: number,
  regs: LineRegs,
  width: number,
  out: BgLineBuffers,
): void {
  const hires = regs.mode === 5 || regs.mode === 6;
  const W = hires ? width * 2 : width,
    block = hires ? mosaic * 2 : mosaic;
  for (let l = 0; l < 4; l++) {
    if (!bpp[l] || !(shown & (1 << l))) continue;
    const layer = ppu.bg[l]!;
    const my = layer.mosaic && mosaic > 1 ? y - (y % mosaic) : y;
    const ix = out.index[l]!,
      pr = out.prio[l]!;
    // Palette bits only matter on BG1's 8bpp tiles (direct color).
    const pal = l === 0 && bpp[0] === 8 && regs.mode !== 7 ? out.pal : null;
    if (regs.mode === 7) drawMode7Line(ppu, regs.m7, my, width, ix, pr, l === 1);
    else if (regs.mode === 2 || regs.mode === 4 || regs.mode === 6)
      drawOptLine(ppu, regs, l, bpp[l]!, my, width, out, pal, hires);
    else {
      const [sx, sy] = regs.scroll[l]!;
      const lr = regs.bg[l]!;
      if (hires) drawTileLine(ppu.vram, 5, lr, l, bpp[l]!, sx * 2, sy, my, W, ix, pr, pal, 0, true);
      else drawTileLine(ppu.vram, regs.mode, lr, l, bpp[l]!, sx, sy, my, width, ix, pr, pal);
    }
    if (layer.mosaic && mosaic > 1) {
      for (let x = 0; x < W; x++) {
        const sx = x - (x % block);
        ix[x] = ix[sx]!;
        pr[x] = pr[sx]!;
        if (pal) pal[x] = pal[sx]!;
      }
    }
  }
}

// One line of a tiled background (layer registers `layer`, BG number `l`) into ix / pr,
// and the entries' palette bits into `pal` when given; from x0 up to `width`. `hires`:
// tiles are 16 pixels wide (an 8x8 setting gives 16x8 tiles: tile n and n + 1), x and
// `sx` in half-pixels.
function drawTileLine(
  vram: Uint16Array,
  mode: BgMode,
  layer: BgLayer,
  l: number,
  bpp: number,
  sx: number,
  sy: number,
  y: number,
  width: number,
  ix: Uint8Array,
  pr: Uint8Array,
  pal: Uint8Array | null = null,
  x0 = 0,
  hires = false,
): void {
  const tileSize = layer.bigTiles ? 16 : 8;
  const tileW = hires ? 16 : tileSize;
  const [columns, rows] = mapEntries(layer.mapSize);
  const mapW = columns * tileW,
    mapH = rows * tileSize;
  const wy = (((sy + y) % mapH) + mapH) % mapH;
  const row = Math.floor(wy / tileSize);
  const fineY = wy % tileSize;
  const words = bpp * 4;
  // Mode 0 gives each BG its own 32 colors; other 2bpp/4bpp layers share 0-127.
  const palBase = mode === 0 ? l * 32 : 0;
  const palStride = bpp === 2 ? 4 : bpp === 4 ? 16 : 0;
  if (width - x0 > SNES_MAX_WIDTH * 2) throw new RangeError(`tile line of ${width - x0} pixels`);
  const cells = tileW >> 3;
  const { index, prio } = cellLine;
  // Whole 8-pixel cells into cellLine, from the one x0 is in; then the pixels shown.
  const start = (((sx + x0) % mapW) + mapW) % mapW,
    fine = start & 7,
    end = fine + width - x0;
  for (let at = 0, wx = start - fine; at < end; at += 8, wx = wx + 8 < mapW ? wx + 8 : 0) {
    const entry = vram[layerMapAddress(layer, Math.floor(wx / tileW), row)]!;
    const hflip = entry & 0x4000,
      cell = (wx % tileW) >> 3;
    let ty = entry & 0x8000 ? tileSize - 1 - fineY : fineY,
      t = (entry & 0x3ff) + (hflip ? cells - 1 - cell : cell);
    if (ty >= 8) {
      t += 16;
      ty -= 8;
    }
    const palBits = (entry >> 10) & 7;
    const address = layer.chars + (t & 0x3ff) * words + ty;
    drawCell(vram, address, bpp, hflip !== 0, palBase + palBits * palStride, index, at >> 2);
    prio[at >> 2] = prio[(at >> 2) + 1] = entry & 0x2000 ? 0x01010101 : 0;
    if (pal) {
      const to = Math.min(width, x0 + at + 8 - fine);
      for (let x = Math.max(x0, x0 + at - fine); x < to; x++) pal[x] = palBits;
    }
  }
  const { indexBytes, prioBytes } = cellLine;
  for (let x = x0, i = fine; x < width; x++, i++) {
    ix[x] = indexBytes[i]!;
    pr[x] = prioBytes[i]!;
  }
}

// A line of whole cells, one byte per pixel, written four pixels at a time: up to 7 pixels
// more than a line before and after the part shown.
const CELL_LINE = SNES_MAX_WIDTH * 2 + 16;
const cellLine = (() => {
  const index = new Int32Array(CELL_LINE >> 2),
    prio = new Int32Array(CELL_LINE >> 2);
  return {
    index,
    prio,
    indexBytes: new Uint8Array(index.buffer),
    prioBytes: new Uint8Array(prio.buffer),
  };
})();

// A bitplane byte spread over the bytes of a word, one byte per pixel (in memory order)
// with the plane's bit lowest: pixels 0..3 (bits 7..4) and 4..7, and the same mirrored.
const planeWords = (bitOf: (px: number) => number): Int32Array => {
  const words = new Int32Array(256),
    bytes = new Uint8Array(words.buffer);
  for (let b = 0; b < 256; b++)
    for (let px = 0; px < 4; px++) bytes[b * 4 + px] = (b >> bitOf(px)) & 1;
  return words;
};
const PLANE_LEFT = planeWords((px) => 7 - px),
  PLANE_RIGHT = planeWords((px) => 3 - px),
  FLIP_LEFT = planeWords((px) => px),
  FLIP_RIGHT = planeWords((px) => 4 + px);

// One row of an 8x8 tile into words i and i + 1 of `out`. The row's first two bitplanes are
// VRAM word `at`, the next two 8 words on. `base` is added to every color but 0.
function drawCell(
  vram: Uint16Array,
  at: number,
  bpp: number,
  flip: boolean,
  base: number,
  out: Int32Array,
  i: number,
): void {
  const L = flip ? FLIP_LEFT : PLANE_LEFT,
    R = flip ? FLIP_RIGHT : PLANE_RIGHT;
  let left = 0,
    right = 0;
  for (let plane = 0; plane < bpp; plane += 2, at += 8) {
    const w = vram[at & 0x7fff]!,
      lo = w & 255,
      hi = w >> 8;
    left |= (L[lo]! | (L[hi]! << 1)) << plane;
    right |= (R[lo]! | (R[hi]! << 1)) << plane;
  }
  // Only 2 and 4 bit tiles have a base: 1 in every byte whose color is not 0, times it.
  if (base) {
    left |= Math.imul((left | (left >> 1) | (left >> 2) | (left >> 3)) & 0x01010101, base);
    right |= Math.imul((right | (right >> 1) | (right >> 2) | (right >> 3)) & 0x01010101, base);
  }
  out[i] = left;
  out[i + 1] = right;
}

// The BG3 map entry at pixel (x, y) of BG3's plane: how modes 2 and 4 read their
// offset-per-tile table.
function bg3Entry(vram: Uint16Array, bg3: BgLayer, x: number, y: number): number {
  const tileSize = bg3.bigTiles ? 16 : 8;
  const [columns, rows] = mapEntries(bg3.mapSize);
  const col = Math.floor((x & 0xffff) / tileSize) % columns,
    row = Math.floor((y & 0xffff) / tileSize) % rows;
  return vram[layerMapAddress(bg3, col, row)]!;
}

// One line of BG1 or BG2 (l = 0, 1) in mode 2 or 4: drawn per 8-pixel column of the layer
// (columns start where the layer's own fine scroll puts them). Column 0 uses the layer's
// scroll. Column n >= 1 reads entry n - 1 of BG3's map from BG3's scroll (horizontal
// scroll bits 3+ only): the entry on BG3's row is the horizontal offset and, in mode 2,
// the entry 8 pixels below is the vertical one. An entry applies when its bit 13 (BG1) or
// 14 (BG2) is set. A horizontal offset replaces the scroll above the 3 fine bits; a
// vertical one replaces the whole vertical scroll. In mode 4 there is one entry per
// column, vertical when bit 15 is set. Mode 6 reads as mode 2, its columns 16 half-pixels
// wide (`hires`: x and horizontal scroll doubled). After the hardware as public documents describe
// it (fullsnes, higan), not checked against a console.
function drawOptLine(
  ppu: VirtualSnesPpu,
  regs: LineRegs,
  l: number,
  bpp: number,
  y: number,
  width: number,
  out: BgLineBuffers,
  pal: Uint8Array | null,
  hires = false,
): void {
  const k = hires ? 2 : 1,
    W = width * k;
  const [sx, sy] = regs.scroll[l]!;
  const [tx, ty] = regs.scroll[2]!;
  const layer = regs.bg[l]!,
    bg3 = regs.bg[2]!,
    vram = ppu.vram,
    mode = regs.mode;
  const ix = out.index[l]!,
    pr = out.prio[l]!;
  const fine = sx & 7;
  const applies = l === 0 ? 0x2000 : 0x4000;
  // Column 0, the part left of the first column boundary, as usual.
  const end0 = Math.min(W, (8 - fine) * k);
  drawTileLine(vram, mode, layer, l, bpp, sx * k, sy, y, end0, ix, pr, pal, 0, hires);
  for (let n = 1, x = end0; x < W; n++, x += 8 * k) {
    const at = (n - 1) * 8 + (tx & ~7);
    const h = bg3Entry(vram, bg3, at, ty);
    let hs = sx,
      vs = sy;
    if (mode === 4) {
      if (h & applies) {
        if (h & 0x8000) vs = h & 0x3ff;
        else hs = (h & 0x3f8) | fine;
      }
    } else {
      const v = bg3Entry(vram, bg3, at, ty + 8);
      if (h & applies) hs = (h & 0x3f8) | fine;
      if (v & applies) vs = v & 0x3ff;
    }
    // The column's pixels sit at x + fine + (hs & ~7) on the layer's plane.
    const end = Math.min(W, x + 8 * k);
    drawTileLine(vram, mode, layer, l, bpp, hs * k, vs, y, end, ix, pr, pal, x, hires);
  }
}

// One line of the Mode 7 plane (128x128 tiles of 8x8, 8bpp) into ix / pr. `ext`: as
// EXTBG's BG2, the low seven bits as the color and bit 7 as the priority.
// VRAM word i holds map byte i (low) and pixel byte i (high): the map is 128x128 bytes,
// tile t's pixel (x, y) is the high byte of word t * 64 + y * 8 + x.
function drawMode7Line(
  ppu: VirtualSnesPpu,
  m: Mode7Regs,
  y: number,
  width: number,
  ix: Uint8Array,
  pr: Uint8Array,
  ext = false,
): void {
  const vram = ppu.vram;
  pr.fill(0);
  const a = m.a,
    b = m.b,
    c = m.c,
    d = m.d;
  const x0 = s13(m.centerX),
    y0 = s13(m.centerY),
    hofs = s13(m.scrollX),
    vofs = s13(m.scrollY);
  const sy = m.flipY ? (ppu.tall ? ppu.height - 1 : 255) - y : y;
  const hx = clip10(hofs - x0),
    vy = clip10(vofs - y0);
  const baseX = ((a * hx) & ~63) + ((b * vy) & ~63) + ((b * sy) & ~63) + (x0 << 8);
  const baseY = ((c * hx) & ~63) + ((d * vy) & ~63) + ((d * sy) & ~63) + (y0 << 8);
  for (let x = 0; x < width; x++) {
    const sx = m.flipX ? width - 1 - x : x;
    const px = (baseX + a * sx) >> 8,
      py = (baseY + c * sx) >> 8;
    const outside = px < 0 || px > 1023 || py < 0 || py > 1023;
    if (outside && m.wrap === 'clear') {
      ix[x] = 0;
      continue;
    }
    const tx = px & 1023,
      ty = py & 1023;
    const tile = outside && m.wrap === 'tile0' ? 0 : vram[(ty >> 3) * 128 + (tx >> 3)]! & 0xff;
    const v = vram[tile * 64 + (ty & 7) * 8 + (tx & 7)]! >> 8;
    if (ext) {
      ix[x] = v & 0x7f;
      pr[x] = v >> 7;
    } else ix[x] = v;
  }
}

export {
  BgLineBuffers,
  newBgLineBuffers,
  drawBgLine,
  drawTileLine,
  drawOptLine,
  drawMode7Line,
  s13,
  clip10,
};
