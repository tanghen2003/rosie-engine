// SNES tile and tilemap formats, and a tile bank that deduplicates tiles (with flips).
//
// Tiles are 8x8 planar bitmaps in VRAM words. Each row of a bit-plane pair is one word
// (low byte = even plane, high byte = odd plane):
//   2bpp  8 words   rows 0-7 of planes 0/1
//   4bpp  16 words  planes 0/1, then planes 2/3
//   8bpp  32 words  planes 0/1, 2/3, 4/5, 6/7
// Pixel bit 7 of a plane byte is the leftmost pixel.
//
// A tilemap entry is one word:
//   bit 15 vflip, 14 hflip, 13 priority, 10-12 palette, 0-9 tile number

type Bpp = 2 | 4 | 8;

function checkBpp(bpp: number): asserts bpp is Bpp {
  if (bpp !== 2 && bpp !== 4 && bpp !== 8) throw new RangeError(`bits per pixel ${bpp}`);
}

// Words per tile at a depth: 8, 16 or 32.
function tileWords(bpp: Bpp): number {
  checkBpp(bpp);
  return bpp * 4;
}

// 64 color indices (row by row) → the tile's VRAM words.
function encodeTile(pixels: ArrayLike<number>, bpp: Bpp): number[] {
  checkBpp(bpp);
  if (pixels.length !== 64) throw new RangeError('a tile has 64 pixels');
  const max = (1 << bpp) - 1;
  const words = new Array<number>(bpp * 4).fill(0);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const c = pixels[y * 8 + x]!;
      if (!Number.isInteger(c) || c < 0 || c > max)
        throw new RangeError(`pixel ${c} does not fit ${bpp} bits`);
      const bit = 7 - x;
      for (let plane = 0; plane < bpp; plane++)
        if ((c >> plane) & 1) words[(plane >> 1) * 8 + y]! |= 1 << (bit + (plane & 1) * 8);
    }
  return words;
}

// One pixel of a tile stored at `address` (a word address; wraps in 64 KiB of VRAM).
function tilePixel(
  vram: ArrayLike<number>,
  address: number,
  bpp: Bpp,
  x: number,
  y: number,
): number {
  const bit = 7 - (x & 7),
    row = y & 7;
  let c = 0;
  for (let pair = 0; pair < bpp >> 1; pair++) {
    const w = vram[(address + pair * 8 + row) & 0x7fff]!;
    c |= ((w >> bit) & 1) << (pair * 2);
    c |= ((w >> (bit + 8)) & 1) << (pair * 2 + 1);
  }
  return c;
}

// The 64 pixels of a stored tile.
function decodeTile(vram: ArrayLike<number>, address: number, bpp: Bpp): number[] {
  const out: number[] = [];
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) out.push(tilePixel(vram, address, bpp, x, y));
  return out;
}

type MapEntryOptions = { palette?: number; priority?: boolean; hflip?: boolean; vflip?: boolean };

function mapEntry(tile: number, o: MapEntryOptions = {}): number {
  if (!Number.isInteger(tile) || tile < 0 || tile > 1023) throw new RangeError(`tile ${tile}`);
  const palette = o.palette ?? 0;
  if (!Number.isInteger(palette) || palette < 0 || palette > 7)
    throw new RangeError(`palette ${palette}`);
  return (
    tile |
    (palette << 10) |
    (o.priority ? 0x2000 : 0) |
    (o.hflip ? 0x4000 : 0) |
    (o.vflip ? 0x8000 : 0)
  );
}

type MapEntryFields = Required<MapEntryOptions> & { tile: number };
function readMapEntry(word: number): MapEntryFields {
  return {
    tile: word & 0x3ff,
    palette: (word >> 10) & 7,
    priority: (word & 0x2000) !== 0,
    hflip: (word & 0x4000) !== 0,
    vflip: (word & 0x8000) !== 0,
  };
}

// A tile placed by the bank: the stored tile and the flips that reproduce the input.
type BankedTile = { tile: number; hflip: boolean; vflip: boolean };

// Collects 8x8 tiles and stores each distinct one once. A tile that is a mirror image of a
// stored one reuses it with flip bits, as SNES games do to save VRAM. Tile 0 can be
// reserved as blank (`reserveBlank`), which most layers want for empty map cells.
class SnesTileBank {
  private readonly keys = new Map<string, BankedTile>();
  private readonly stored: number[][] = [];

  constructor(
    readonly bpp: Bpp,
    readonly capacity = 1024,
    reserveBlank = true,
  ) {
    checkBpp(bpp);
    if (reserveBlank) this.add(new Array<number>(64).fill(0));
  }

  get count(): number {
    return this.stored.length;
  }

  // Returns where the tile lives; adds it if no stored tile (or flip of one) matches.
  add(pixels: ArrayLike<number>, allowFlips = true): BankedTile {
    const key = (h: boolean, v: boolean) => {
      let s = '';
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++)
          s += String.fromCharCode(97 + pixels[(v ? 7 - y : y) * 8 + (h ? 7 - x : x)]!);
      return s;
    };
    const plain = key(false, false);
    const found = this.keys.get(plain);
    if (found) return found;
    if (allowFlips)
      for (const [h, v] of [
        [true, false],
        [false, true],
        [true, true],
      ] as const) {
        const hit = this.keys.get(key(h, v));
        if (hit && !hit.hflip && !hit.vflip) return { tile: hit.tile, hflip: h, vflip: v };
      }
    if (this.stored.length >= this.capacity) throw new RangeError('tile bank is full');
    const placed = { tile: this.stored.length, hflip: false, vflip: false };
    this.stored.push(encodeTile(pixels, this.bpp));
    this.keys.set(plain, placed);
    return placed;
  }

  // All stored tiles as consecutive VRAM words, ready for VirtualSnesPpu.writeVram.
  words(): number[] {
    return this.stored.flat();
  }
}

// Cuts an image (color indices, row by row) into 8x8 tiles, left to right, top to bottom.
// Width and height must be multiples of 8.
function sliceTiles(pixels: ArrayLike<number>, width: number, height: number): number[][] {
  if (width % 8 || height % 8 || pixels.length !== width * height)
    throw new RangeError('image must be whole 8x8 tiles');
  const tiles: number[][] = [];
  for (let ty = 0; ty < height; ty += 8)
    for (let tx = 0; tx < width; tx += 8) {
      const t: number[] = [];
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) t.push(pixels[(ty + y) * width + tx + x]!);
      tiles.push(t);
    }
  return tiles;
}

export {
  Bpp,
  tileWords,
  encodeTile,
  tilePixel,
  decodeTile,
  MapEntryOptions,
  MapEntryFields,
  mapEntry,
  readMapEntry,
  BankedTile,
  SnesTileBank,
  sliceTiles,
};
