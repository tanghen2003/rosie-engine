// Turns the text art into console data once: tile banks, map entries, the sprite atlas
// and palettes. Pure functions of the content, built when the module loads.
import { SnesTileBank, encodeTile, mapEntry, rgb15, sliceTiles, toRgb15 } from '@rosie-engine/snes';
import { BG_PALETTES, BgPaletteName, METATILES, battleBackdrop } from '../content/tiles.js';
import { SPRITES, SPRITE_PALETTES, SpritePaletteName } from '../content/sprites.js';
import { FONT, FONT_CHARS } from '../content/font.js';

// VRAM layout (word addresses).
//   0x0000-0x3FFF  BG1/BG2 4bpp tiles (field or battle set), or the Mode 7 plane on the title
//   0x4000-0x47FF  BG3 2bpp tiles: window frame and font
//   0x4800-0x4FFF  BG3 map (64x32: the 256-wide UI, and empty cells either side of it)
//   0x5000-0x57FF  BG1 map (64x32)
//   0x5800-0x5FFF  BG2 map (64x32)
//   0x6000-0x7FEF  sprite tiles (two tables of 256)
//   0x7FFF         which BG tile set is loaded (the VRAM remembers, so snapshots do too)
const VRAM = {
  bgChars: 0x0000,
  textChars: 0x4000,
  textMap: 0x4800,
  bg1Map: 0x5000,
  bg2Map: 0x5800,
  objChars: 0x6000,
  marker: 0x7fff,
} as const;

// Hardware palettes. BG3 (2bpp) palettes 0-3 sit on CGRAM 0-15, so the 4bpp tile sets
// start at palette 2 (CGRAM 32).
const FIELD_PAL: Record<BgPaletteName, number> = { meadow: 2, village: 3, cave: 4 };
const FILL_PAL = 5; // colors 1-3: color 0 of meadow, village, cave
const BACKDROP_PAL = 2;

const glyph = (i: number) => FONT[i]!;
const charIndex = (ch: string) => Math.max(0, FONT_CHARS.indexOf(ch));

// --- Field tile set: metatiles cut into 8x8 tiles, plus three solid fill tiles. ---------
// Metatile color 0 is opaque in the art but transparent on the console's BGs, so BG2 sits
// under BG1 filled with each metatile's color 0: the picture comes out the same.
type MetaEntry = { tiles: [number, number, number, number]; fill: number };
const fieldBank = new SnesTileBank(4);
const SOLID = [1, 2, 3].map((c) => fieldBank.add(new Array<number>(64).fill(c), false).tile);
const META: Record<string, MetaEntry> = {};
for (const [name, m] of Object.entries(METATILES)) {
  const px: number[] = [];
  for (const row of m.rows) for (const ch of row) px.push(ch === '.' ? 0 : parseInt(ch, 16));
  const pal = FIELD_PAL[m.palette];
  const tiles = sliceTiles(px, 16, 16).map((t) => {
    const b = fieldBank.add(t);
    return mapEntry(b.tile, { palette: pal, hflip: b.hflip, vflip: b.vflip });
  }) as MetaEntry['tiles'];
  const fillIndex = (['meadow', 'village', 'cave'] as const).indexOf(m.palette);
  META[name] = { tiles, fill: mapEntry(SOLID[fillIndex]!, { palette: FILL_PAL }) };
}
const FIELD_WORDS = fieldBank.words();

function fieldCgram(): { index: number; colors: number[] }[] {
  const out = (Object.keys(FIELD_PAL) as BgPaletteName[]).map((p) => ({
    index: FIELD_PAL[p] * 16,
    colors: BG_PALETTES[p].map(toRgb15),
  }));
  out.push({
    index: FILL_PAL * 16,
    colors: [
      0,
      ...(['meadow', 'village', 'cave'] as const).map((p) => toRgb15(BG_PALETTES[p][0]!)),
    ],
  });
  return out;
}

// --- Battle backdrops: 256x144 images as 32x18 tiles. ---------------------------------
type Backdrop = { words: number[]; map: number[]; colors: number[] };
function buildBackdrop(kind: 'coast' | 'shrine'): Backdrop {
  const img = battleBackdrop(kind);
  const bank = new SnesTileBank(4);
  const map = sliceTiles(img.pixels, 256, 144).map((t) => {
    const b = bank.add(t);
    return mapEntry(b.tile, { palette: BACKDROP_PAL, hflip: b.hflip, vflip: b.vflip });
  });
  return { words: bank.words(), map, colors: img.palette.map(toRgb15) };
}
const BACKDROPS = { coast: buildBackdrop('coast'), shrine: buildBackdrop('shrine') };

// --- BG3: window frame and two fonts (on the window fill, and on transparency). ---------
// 2bpp colors: 1 window fill, 2 shadow/frame dark, 3 ink/frame light.
const TEXT_TILE = {
  blank: 0,
  fill: 1,
  frame: 2, // 8 tiles: TL T TR L R BL B BR
  font: 16, // on the window fill
  fontClear: 16 + 96, // on transparency
} as const;
function frameTile(part: number): number[] {
  // part: 0 TL, 1 T, 2 TR, 3 L, 4 R, 5 BL, 6 B, 7 BR
  const px: number[] = [];
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const top = part <= 2,
        bottom = part >= 5,
        left = part === 0 || part === 3 || part === 5,
        right = part === 2 || part === 4 || part === 7;
      const dy = top ? y : bottom ? 7 - y : 9,
        dx = left ? x : right ? 7 - x : 9;
      const d = Math.min(dx, dy);
      // Rounded corners: cut the outermost corner pixels.
      if ((top || bottom) && (left || right) && dx + dy < 2) px.push(0);
      else px.push(d === 0 ? 2 : d === 1 ? 3 : d === 2 ? 2 : 1);
    }
  return px;
}
function glyphTile(i: number, background: number): number[] {
  const g = glyph(i);
  const ink = (x: number, y: number) => x >= 0 && y >= 0 && g[y]?.[x] === '#';
  const px: number[] = [];
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) px.push(ink(x, y) ? 3 : ink(x - 1, y - 1) ? 2 : background);
  return px;
}
const textTiles: number[][] = [new Array<number>(64).fill(0), new Array<number>(64).fill(1)];
for (let p = 0; p < 8; p++) textTiles.push(frameTile(p));
while (textTiles.length < TEXT_TILE.font) textTiles.push(new Array<number>(64).fill(0));
for (let i = 0; i < 96; i++)
  textTiles.push(i < FONT.length ? glyphTile(i, 1) : new Array<number>(64).fill(1));
for (let i = 0; i < FONT.length; i++) textTiles.push(glyphTile(i, 0));
const TEXT_WORDS = textTiles.flatMap((t) => encodeTile(t, 2));

// --- Sprites: every image packed into the two 16x16-cell sprite tables. -----------------
// A sprite of size n reads cells (c..c+n/8-1, r..r+n/8-1) of its table, so each image gets
// a block of cells that does not cross the table edge. Small sprites are 16x16, large
// 32x32 (OBJ size select 3); bigger images are made of several large sprites.
type Part = { dx: number; dy: number; tile: number; large: boolean };
type SpriteImage = { parts: Part[]; w: number; h: number };
const cells: boolean[] = new Array(16 * 32).fill(false);
cells[511] = true; // tile 511 holds the VRAM marker word
const objWords = new Array<number>(512 * 16).fill(0);

function alloc(wc: number, hc: number): { col: number; row: number } {
  for (let row = 0; row < 32; row++)
    for (let col = 0; col + wc <= 16; col++) {
      if ((row % 16) + hc > 16) continue;
      let free = true;
      for (let y = 0; y < hc && free; y++)
        for (let x = 0; x < wc && free; x++) if (cells[(row + y) * 16 + col + x]) free = false;
      if (!free) continue;
      for (let y = 0; y < hc; y++)
        for (let x = 0; x < wc; x++) cells[(row + y) * 16 + col + x] = true;
      return { col, row };
    }
  throw new RangeError('sprite tables are full');
}
// Writes pixels (w x h, color indices) into cells starting at (col, row).
function blit(px: readonly number[], w: number, h: number, col: number, row: number) {
  for (let ty = 0; ty < h / 8; ty++)
    for (let tx = 0; tx < w / 8; tx++) {
      const tile = (row + ty) * 16 + col + tx;
      for (let y = 0; y < 8; y++) {
        let lo = 0,
          hi = 0;
        for (let x = 0; x < 8; x++) {
          const c = px[(ty * 8 + y) * w + tx * 8 + x] ?? 0;
          const bit = 7 - x;
          lo |= ((c & 1) << bit) | (((c >> 1) & 1) << (bit + 8));
          hi |= (((c >> 2) & 1) << bit) | (((c >> 3) & 1) << (bit + 8));
        }
        objWords[tile * 16 + y] = lo;
        objWords[tile * 16 + 8 + y] = hi;
      }
    }
}
const tileOf = (col: number, row: number) => ((row & 16) << 4) | ((row & 15) << 4) | col;

// Packs an image of w x h (multiples of 16) into 16x16 or 32x32 sprites.
function addImage(px: readonly number[], w: number, h: number): SpriteImage {
  const unit = w >= 32 && h >= 32 ? 32 : 16;
  const pw = Math.ceil(w / unit) * unit,
    ph = Math.ceil(h / unit) * unit;
  const padded = new Array<number>(pw * ph).fill(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) padded[y * pw + x] = px[y * w + x]!;
  const parts: Part[] = [];
  for (let y = 0; y < ph; y += unit)
    for (let x = 0; x < pw; x += unit) {
      const { col, row } = alloc(unit / 8, unit / 8);
      const sub: number[] = [];
      for (let yy = 0; yy < unit; yy++)
        for (let xx = 0; xx < unit; xx++) sub.push(padded[(y + yy) * pw + x + xx]!);
      blit(sub, unit, unit, col, row);
      parts.push({ dx: x, dy: y, tile: tileOf(col, row), large: unit === 32 });
    }
  return { parts, w, h };
}

function artPixels(rows: readonly string[]): number[] {
  const px: number[] = [];
  for (const r of rows) for (const ch of r) px.push(ch === '.' ? 0 : parseInt(ch, 16));
  return px;
}
type SpriteName = keyof typeof SPRITES;
const IMAGES = {} as Record<SpriteName, SpriteImage>;
for (const [name, art] of Object.entries(SPRITES) as [SpriteName, (typeof SPRITES)[SpriteName]][])
  IMAGES[name] = addImage(artPixels(art.rows), art.rows[0]!.length, art.rows.length);
const paletteOf = (name: SpriteName): SpritePaletteName => SPRITES[name].palette;

// Glyph sprites: damage digits (8x8 in a 16x16 sprite) and the big title letters (16x16).
// Colors: 1 ink, 2 shadow (small); 1-3 ink gradient, 4 shadow (big).
function smallGlyph(ch: string): SpriteImage {
  const g = glyph(charIndex(ch));
  const px = new Array<number>(256).fill(0);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      if (g[y]![x] === '#') px[y * 16 + x] = 1;
      else if (y && x && g[y - 1]![x - 1] === '#') px[y * 16 + x] = 2;
    }
  return addImage(px, 16, 16);
}
function bigGlyph(ch: string): SpriteImage {
  const g = glyph(charIndex(ch));
  const ink = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < 16 && y < 16 && g[y >> 1]![x >> 1] === '#';
  const px: number[] = [];
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++)
      px.push(
        ink(x, y)
          ? 1 + Math.min(2, Math.floor(y / 5))
          : ink(x - 1, y - 1) || ink(x - 2, y - 2)
            ? 4
            : 0,
      );
  return addImage(px, 16, 16);
}
const DIGITS: Record<string, SpriteImage> = {};
for (const ch of '0123456789Mis') DIGITS[ch] = smallGlyph(ch);
const BIG: Record<string, SpriteImage> = {};
for (const ch of 'SALTWINDGPRE') BIG[ch] = bigGlyph(ch);
const OBJ_WORDS = objWords.slice(0, 511 * 16);

// Sprite palettes.
const spritePalette = (p: SpritePaletteName) => [0, ...SPRITE_PALETTES[p].map(toRgb15)];
const TITLE_LETTERS = [
  0,
  rgb15(248, 240, 176),
  rgb15(248, 200, 88),
  rgb15(216, 136, 40),
  rgb15(24, 24, 72),
];
const DIGIT_COLORS = {
  damage: [0, rgb15(248, 248, 248), rgb15(16, 16, 32)],
  heal: [0, rgb15(136, 248, 152), rgb15(16, 32, 16)],
  mp: [0, rgb15(136, 200, 248), rgb15(16, 16, 48)],
};

export {
  VRAM,
  FIELD_PAL,
  FILL_PAL,
  BACKDROP_PAL,
  META,
  FIELD_WORDS,
  fieldCgram,
  BACKDROPS,
  TEXT_TILE,
  TEXT_WORDS,
  charIndex,
  Part,
  SpriteImage,
  SpriteName,
  IMAGES,
  paletteOf,
  DIGITS,
  BIG,
  OBJ_WORDS,
  spritePalette,
  TITLE_LETTERS,
  DIGIT_COLORS,
};
