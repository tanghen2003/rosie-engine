// Debug views of a VirtualSnesPpu, as RGBA buffers and plain data, for inspectors and
// tests. Like the NES PpuDebugViews they only read the PPU; HDMA, color math, brightness
// and windows are not applied (these show memory, not the picture).
//
//   snesPaletteColors   the 256 CGRAM entries as RGB
//   drawSnesCgram       CGRAM as a 16x16 grid of swatches (128x128 by default)
//   drawSnesTiles       tiles from a VRAM word address as a sheet, in a chosen bpp and
//                       palette (sprite and background graphics)
//   drawSnesBgMap       a background layer's whole tilemap with its mode's bpp and
//                       palettes, or the 1024x1024 Mode 7 plane
//   snesSpriteBoxes     OAM entries on screen with their rectangles
//   snesSpritesPerLine  sprites on each line; more than 32 means the hardware drops some
//   snesSpriteLoad      per line: sprites found and slivers among the 32 kept, with the
//                       hardware's range / time over flags
//   drawSnesSpriteLoad  the same as bars (sprites left, slivers right), red past the limits
//
// Pixels with color 0 (transparent) are drawn in the backdrop color, CGRAM 0.
import { VirtualSnesPpu, mapEntries, BgMode } from './VirtualSnesPpu.js';
import { rgb24 } from './SnesColor.js';
import { tilePixel, Bpp } from './SnesTiles.js';
import { newSnesSpriteLine, snesSpriteLine } from './SnesSpriteLine.js';

type SnesView = { width: number; height: number; data: Uint8ClampedArray };
type SnesSpriteBox = {
  index: number;
  x: number;
  y: number;
  size: number;
  tile: number;
  palette: number;
  priority: number;
};

const BG_BPP: Record<BgMode, readonly number[]> = {
  0: [2, 2, 2, 2],
  1: [4, 4, 2, 0],
  2: [4, 4, 0, 0],
  3: [8, 4, 0, 0],
  4: [8, 2, 0, 0],
  5: [4, 2, 0, 0],
  6: [4, 0, 0, 0],
  7: [8, 0, 0, 0],
};
const SNES_LINE_SPRITES = 32;

function put(out: Uint8ClampedArray, o: number, color: number) {
  const [r, g, b] = rgb24(color);
  out[o] = r;
  out[o + 1] = g;
  out[o + 2] = b;
  out[o + 3] = 255;
}

function snesPaletteColors(ppu: VirtualSnesPpu): [number, number, number][] {
  return Array.from(ppu.cgram, (c) => rgb24(c));
}

function drawSnesCgram(ppu: VirtualSnesPpu, swatch = 8): SnesView {
  if (!Number.isInteger(swatch) || swatch < 1) throw new RangeError(`swatch ${swatch}`);
  const width = 16 * swatch;
  const data = new Uint8ClampedArray(width * width * 4);
  for (let y = 0; y < width; y++)
    for (let x = 0; x < width; x++)
      put(data, (y * width + x) * 4, ppu.cgram[((y / swatch) | 0) * 16 + ((x / swatch) | 0)]!);
  return { width, height: width, data };
}

type TileSheetOptions = {
  bpp: Bpp;
  // First CGRAM entry of the palette (pixel c shows CGRAM palette + c). Default 0.
  palette?: number;
  // Tiles per row (default 16, as sprite tiles are laid out) and number of tiles.
  columns?: number;
  count?: number;
};

// `count` tiles from word `address` (default: 256, one sprite table at 4bpp).
function drawSnesTiles(ppu: VirtualSnesPpu, address: number, o: TileSheetOptions): SnesView {
  const { bpp } = o;
  if (bpp !== 2 && bpp !== 4 && bpp !== 8) throw new RangeError(`bpp ${String(bpp)}`);
  const palette = o.palette ?? 0,
    columns = o.columns ?? 16,
    count = o.count ?? 256;
  if (!(Number.isInteger(columns) && columns >= 1 && Number.isInteger(count) && count >= 1))
    throw new RangeError('columns and count must be positive integers');
  const rows = Math.ceil(count / columns);
  const width = columns * 8,
    height = rows * 8;
  const data = new Uint8ClampedArray(width * height * 4);
  const words = bpp * 4;
  for (let t = 0; t < rows * columns; t++) {
    const ox = (t % columns) * 8,
      oy = ((t / columns) | 0) * 8;
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const c = t < count ? tilePixel(ppu.vram, (address + t * words) & 0x7fff, bpp, x, y) : 0;
        put(data, ((oy + y) * width + ox + x) * 4, ppu.cgram[c ? (palette + c) & 255 : 0]!);
      }
  }
  return { width, height, data };
}

// Layer `layer` (0..3) as its whole map (map entries x tile size). In mode 7, layer 0 is
// the 1024x1024 plane. A layer the mode does not have throws.
function drawSnesBgMap(ppu: VirtualSnesPpu, layer: number): SnesView {
  const bpp = BG_BPP[ppu.mode][layer];
  if (!bpp) throw new RangeError(`mode ${ppu.mode} has no BG${layer + 1}`);
  const vram = ppu.vram;
  if (ppu.mode === 7) {
    const size = 1024;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const tile = vram[(y >> 3) * 128 + (x >> 3)]! & 0xff;
        const c = vram[tile * 64 + (y & 7) * 8 + (x & 7)]! >> 8;
        put(data, (y * size + x) * 4, ppu.cgram[c]!);
      }
    return { width: size, height: size, data };
  }
  const l = ppu.bg[layer]!;
  const tileSize = l.bigTiles ? 16 : 8;
  const [columns, rows] = mapEntries(l.mapSize);
  const width = columns * tileSize,
    height = rows * tileSize;
  const data = new Uint8ClampedArray(width * height * 4);
  const words = bpp * 4;
  const palBase = ppu.mode === 0 ? layer * 32 : 0;
  const palStride = bpp === 2 ? 4 : bpp === 4 ? 16 : 0;
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < columns; col++) {
      const entry = vram[ppu.mapAddress(layer, col, row)]!;
      const pal = palBase + ((entry >> 10) & 7) * palStride;
      for (let fy = 0; fy < tileSize; fy++)
        for (let fx = 0; fx < tileSize; fx++) {
          const py = entry & 0x8000 ? tileSize - 1 - fy : fy;
          const px = entry & 0x4000 ? tileSize - 1 - fx : fx;
          const t = ((entry & 0x3ff) + (px >> 3) + (py >> 3) * 16) & 0x3ff;
          const c = tilePixel(vram, (l.chars + t * words) & 0x7fff, bpp as Bpp, px & 7, py & 7);
          const o = ((row * tileSize + fy) * width + col * tileSize + fx) * 4;
          put(data, o, ppu.cgram[c ? pal + c : 0]!);
        }
    }
  return { width, height, data };
}

// Sprites with at least one pixel on the picture, in OAM order. A sprite that wraps from
// the bottom shows with a negative y.
function snesSpriteBoxes(ppu: VirtualSnesPpu): SnesSpriteBox[] {
  const wrap = ppu.tall ? 512 : 256;
  const out: SnesSpriteBox[] = [];
  for (let i = 0; i < 128; i++) {
    const s = ppu.sprite(i);
    const size = ppu.spriteSize(s.large);
    const y = s.y + size > wrap ? s.y - wrap : s.y;
    if (s.x <= -size || s.x >= ppu.width || y >= ppu.height || y + size <= 0) continue;
    out.push({
      index: i,
      x: s.x,
      y,
      size,
      tile: s.tile,
      palette: s.palette,
      priority: s.priority,
    });
  }
  return out;
}

// Sprites touching each line (horizontally on screen), before the 32-per-line limit.
function snesSpritesPerLine(ppu: VirtualSnesPpu): Uint8Array {
  const counts = new Uint8Array(ppu.height);
  const yWrap = ppu.tall ? 511 : 255;
  for (let i = 0; i < 128; i++) {
    const s = ppu.sprite(i);
    const size = ppu.spriteSize(s.large);
    if (s.x <= -size || s.x >= ppu.width) continue;
    for (let y = 0; y < ppu.height; y++) if (((y - s.y) & yWrap) < size) counts[y] = counts[y]! + 1;
  }
  return counts;
}

// Per line, as the PPU evaluates it (from obj.firstSprite): sprites found, slivers among
// the first 32, and the flags (bit 0 range over, bit 1 time over).
type SnesSpriteLoad = { sprites: Uint8Array; slivers: Uint8Array; flags: Uint8Array };
function snesSpriteLoad(ppu: VirtualSnesPpu): SnesSpriteLoad {
  const h = ppu.height;
  const load = { sprites: new Uint8Array(h), slivers: new Uint8Array(h), flags: new Uint8Array(h) };
  const line = newSnesSpriteLine();
  for (let y = 0; y < h; y++) {
    snesSpriteLine(ppu, y, { sprites: 32, slivers: 34 }, ppu.width, line);
    load.sprites[y] = line.found;
    load.slivers[y] = line.slivers;
    load.flags[y] = line.flags;
  }
  return load;
}

// snesSpriteLoad as a picture `height` lines tall and 2 * (scale * 40) wide: the sprite
// count as a bar on the left, the sliver count on the right, one `scale`-pixel step each
// (bars stop at 40). Grey up to the limit (32 sprites, 34 slivers), red past it; a white
// tick marks the limit.
function drawSnesSpriteLoad(ppu: VirtualSnesPpu, scale = 2): SnesView {
  if (!Number.isInteger(scale) || scale < 1) throw new RangeError(`scale ${scale}`);
  const load = snesSpriteLoad(ppu);
  const half = 40 * scale,
    width = half * 2,
    height = ppu.height;
  const data = new Uint8ClampedArray(width * height * 4);
  const paint = (o: number, r: number, g: number, b: number) => {
    data[o] = r;
    data[o + 1] = g;
    data[o + 2] = b;
    data[o + 3] = 255;
  };
  for (let y = 0; y < height; y++) {
    const bars = [
      [load.sprites[y]!, SNES_LINE_SPRITES],
      [load.slivers[y]!, 34],
    ] as const;
    bars.forEach(([n, limit], side) => {
      for (let x = 0; x < half; x++) {
        const step = Math.floor(x / scale);
        const o = (y * width + side * half + x) * 4;
        if (step === limit) paint(o, 255, 255, 255);
        else if (step >= n) paint(o, 0, 0, 0);
        else if (step < limit) paint(o, 160, 160, 160);
        else paint(o, 230, 40, 40);
      }
    });
  }
  return { width, height, data };
}

export {
  SNES_LINE_SPRITES,
  SnesView,
  SnesSpriteBox,
  TileSheetOptions,
  snesPaletteColors,
  drawSnesCgram,
  drawSnesTiles,
  drawSnesBgMap,
  snesSpriteBoxes,
  snesSpritesPerLine,
  SnesSpriteLoad,
  snesSpriteLoad,
  drawSnesSpriteLoad,
};
