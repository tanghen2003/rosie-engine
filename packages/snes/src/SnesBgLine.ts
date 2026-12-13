// One scanline of the backgrounds, as CGRAM indices (0 = transparent) and tile priority
// bits in per-layer line buffers. Used by SnesRenderer; the render2d translation can use
// the same functions for modes it draws line by line.
import { VirtualSnesPpu, SNES_MAX_WIDTH, mapEntries, Mode7Regs } from './VirtualSnesPpu.js';
import { LineRegs } from './SnesLineRegs.js';

// Per BG (0..3): CGRAM index (0 = transparent) and the tile priority bit, per pixel.
type BgLineBuffers = { index: Uint8Array[]; prio: Uint8Array[] };
const newBgLineBuffers = (width = SNES_MAX_WIDTH): BgLineBuffers => ({
  index: [0, 1, 2, 3].map(() => new Uint8Array(width)),
  prio: [0, 1, 2, 3].map(() => new Uint8Array(width)),
});

// Mode 7 coordinates are 13-bit signed; the scroll minus center term is 10-bit signed.
const s13 = (v: number) => ((v & 0x1fff) ^ 0x1000) - 0x1000;
const clip10 = (v: number) => (v & 0x2000 ? v | ~0x3ff : v & 0x3ff);

// Draws line y of each shown background into its line buffers, then applies mosaic.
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
  for (let l = 0; l < 4; l++) {
    if (!bpp[l] || !(shown & (1 << l))) continue;
    const layer = ppu.bg[l]!;
    const my = layer.mosaic && mosaic > 1 ? y - (y % mosaic) : y;
    const ix = out.index[l]!,
      pr = out.prio[l]!;
    if (ppu.mode === 7) drawMode7Line(ppu, regs.m7, my, width, ix, pr);
    else drawTileLine(ppu, l, bpp[l]!, regs.scroll[l]![0], regs.scroll[l]![1], my, width, ix, pr);
    if (layer.mosaic && mosaic > 1) {
      for (let x = 0; x < width; x++) {
        const sx = x - (x % mosaic);
        ix[x] = ix[sx]!;
        pr[x] = pr[sx]!;
      }
    }
  }
}

// One line of a tiled background into ix / pr.
function drawTileLine(
  ppu: VirtualSnesPpu,
  l: number,
  bpp: number,
  sx: number,
  sy: number,
  y: number,
  width: number,
  ix: Uint8Array,
  pr: Uint8Array,
): void {
  const layer = ppu.bg[l]!;
  const vram = ppu.vram;
  const tileSize = layer.bigTiles ? 16 : 8;
  const [columns, rows] = mapEntries(layer.mapSize);
  const mapW = columns * tileSize,
    mapH = rows * tileSize;
  const wy = (((sy + y) % mapH) + mapH) % mapH;
  const row = Math.floor(wy / tileSize);
  const fineY = wy % tileSize;
  const words = bpp * 4;
  // Mode 0 gives each BG its own 32 colors; other 2bpp/4bpp layers share 0-127.
  const palBase = ppu.mode === 0 ? l * 32 : 0;
  const palStride = bpp === 2 ? 4 : bpp === 4 ? 16 : 0;
  let x = 0;
  while (x < width) {
    const wx = (((sx + x) % mapW) + mapW) % mapW;
    const col = Math.floor(wx / tileSize);
    const entry = vram[ppu.mapAddress(l, col, row)]!;
    let tile = entry & 0x3ff;
    const hflip = entry & 0x4000,
      vflip = entry & 0x8000;
    const prio = entry & 0x2000 ? 1 : 0;
    const pal = palBase + ((entry >> 10) & 7) * palStride;
    let ty = vflip ? tileSize - 1 - fineY : fineY;
    const fx0 = wx % tileSize;
    if (tileSize === 16) {
      if (ty >= 8) tile += 16;
      ty &= 7;
    }
    for (let fx = fx0; fx < tileSize && x < width; fx++, x++) {
      let px = hflip ? tileSize - 1 - fx : fx;
      let t = tile;
      if (px >= 8) {
        t += 1;
        px -= 8;
      }
      const base = (layer.chars + (t & 0x3ff) * words) & 0x7fff;
      const bit = 7 - px;
      let c = 0;
      for (let pair = 0; pair < bpp >> 1; pair++) {
        const w = vram[(base + pair * 8 + ty) & 0x7fff]!;
        c |= ((w >> bit) & 1) << (pair * 2);
        c |= ((w >> (bit + 8)) & 1) << (pair * 2 + 1);
      }
      ix[x] = c ? pal + c : 0;
      pr[x] = prio;
    }
  }
}

// One line of the Mode 7 plane (128x128 tiles of 8x8, 8bpp) into ix / pr.
// VRAM word i holds map byte i (low) and pixel byte i (high): the map is 128x128 bytes,
// tile t's pixel (x, y) is the high byte of word t * 64 + y * 8 + x.
function drawMode7Line(
  ppu: VirtualSnesPpu,
  m: Mode7Regs,
  y: number,
  width: number,
  ix: Uint8Array,
  pr: Uint8Array,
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
    ix[x] = vram[tile * 64 + (ty & 7) * 8 + (tx & 7)]! >> 8;
  }
}

export { BgLineBuffers, newBgLineBuffers, drawBgLine, drawTileLine, drawMode7Line, s13, clip10 };
