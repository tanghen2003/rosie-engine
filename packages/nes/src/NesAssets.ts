// NES art as render2d assets, without redrawing it: a game written for the PPU (tiles as
// drawn rows for setTile, palettes as a PaletteSet for setPalettes, or raw CHR and palette
// RAM) can draw the same pictures on a Stage. In @rosie-engine/nes/render2d.
//
//   const pal = nesPalette(PALETTES);                     // 32 colours: 0-15 tiles, 16-31 sprites
//   const bg = nesTileset(BG_TILES, pal);                 // tile n is tileset tile n + 1
//   const obj = nesTileset(SPRITE_TILES, pal);
//   stage.begin(pal.get(0));                              // the backdrop
//   stage.tilemap(bg, map, { paletteSize: 4 });           // cell palette 0-3 = background palette
//   stage.image(tileFrame(obj, 5), x, y + 1, { paletteOffset: 16 + 4 * group, flipX });
//
// Colour 0 of every tile is transparent, as on the NES. The Stage draws what it is given:
// keep to the NES's rules (STYLE_NES_STRICT reports what does not) for the NES's picture.
import { ImageFrame, IndexedImage, Palette, Tileset, rgba, tileset } from '@rosie-engine/render2d';
import { TileRows, encodeTile } from './ChrTiles.js';
import { PaletteSet } from './PaletteSetup.js';
import { NES_COLORS } from './NesStyle.js';

const COLUMNS = 16; // tiles per row of the tileset image, as a pattern table is laid out

// A tileset of the tiles in `chr` (16 bytes each, tile n at n * 16), laid out like a
// pattern table, 16 to a row.
function tilesFromChr(chr: ArrayLike<number>, count: number, palette?: Palette): Tileset {
  const rows = Math.max(1, Math.ceil(count / COLUMNS));
  const img = new IndexedImage(COLUMNS * 8, rows * 8, undefined, { palette });
  const px = img.indices,
    w = img.width;
  for (let t = 0; t < count; t++) {
    const ox = (t % COLUMNS) * 8,
      oy = Math.floor(t / COLUMNS) * 8;
    for (let r = 0; r < 8; r++) {
      const lo = chr[t * 16 + r]!,
        hi = chr[t * 16 + r + 8]!;
      for (let b = 0; b < 8; b++)
        px[(oy + r) * w + ox + b] = ((lo >> (7 - b)) & 1) | (((hi >> (7 - b)) & 1) << 1);
    }
  }
  return tileset(img, 8);
}

// Tiles as drawn rows (what setTile takes), by tile number: an array or a sparse record.
// Tile n becomes tileset tile n + 1; numbers not given are empty.
function nesTileset(
  tiles: readonly TileRows[] | Readonly<Record<number, TileRows>>,
  palette?: Palette,
): Tileset {
  const keys = Object.keys(tiles).map(Number);
  for (const k of keys)
    if (!Number.isInteger(k) || k < 0 || k > 4095) throw new RangeError(`tile number ${k}`);
  const count = keys.length ? Math.max(...keys) + 1 : 1;
  const chr = new Uint8Array(count * 16);
  // encodeTile checks the rows (8x8, colours 0-3).
  for (const k of keys) chr.set(encodeTile((tiles as Record<number, TileRows>)[k]!), k * 16);
  return tilesFromChr(chr, count, palette);
}

// Tiles as CHR bytes, 16 per tile (a pattern table, both, or ppu.chr). Tile n of the bytes
// becomes tileset tile n + 1, so pattern table 1's tile n is tile 256 + n + 1.
function chrTileset(chr: ArrayLike<number>, palette?: Palette): Tileset {
  if (chr.length % 16 !== 0 || chr.length === 0 || chr.length > 4096 * 16)
    throw new RangeError(`CHR is ${chr.length} bytes: a multiple of 16, up to 4096 tiles`);
  return tilesFromChr(chr, chr.length / 16, palette);
}

// The frame of tileset tile `n` (as numbered above: tile number + 1), for drawing a tile
// as an image (a sprite). 8x16 sprites are two frames, the second 8 rows lower.
function tileFrame(set: Tileset, n: number): ImageFrame {
  if (!Number.isInteger(n) || n < 1 || n > set.count)
    throw new RangeError(`tile ${n}: the tileset has tiles 1..${set.count}`);
  const t = n - 1;
  return set.image.frame(
    (t % set.columns) * set.size,
    Math.floor(t / set.columns) * set.size,
    set.size,
    set.size,
  );
}

// The 32 palette RAM entries as a render2d Palette: from a PaletteSet (as setPalettes
// writes it) or 32 NES colour numbers (ppu.palette). `colors` is the system palette: each
// NES colour as RGBA (NES_COLORS, the default) or as [r, g, b], the form NesConsole takes.
// A game with its own system palette must pass it, or its colours change. Entry 0 is the
// backdrop: begin the Stage with it.
function nesPalette(
  source: PaletteSet | ArrayLike<number>,
  colors: readonly (number | readonly number[])[] = NES_COLORS,
): Palette {
  let ram: number[];
  if ('backdrop' in source) {
    const set = source;
    ram = [];
    for (const list of [set.background ?? [], set.sprites ?? []]) {
      if (list.length > 4) throw new RangeError('at most 4 palettes of each kind');
      for (let g = 0; g < 4; g++) {
        const c = list[g] ?? null;
        if (c && c.length !== 3) throw new RangeError('a palette has 3 colours');
        ram.push(set.backdrop, ...(c ?? [set.backdrop, set.backdrop, set.backdrop]));
      }
    }
  } else {
    if (source.length !== 32)
      throw new RangeError(`palette RAM has 32 entries, not ${source.length}`);
    ram = Array.from(source, (v) => v & 0x3f);
  }
  return new Palette(
    ram.map((v) => {
      if (!Number.isInteger(v) || v < 0 || v > 0x3f) throw new RangeError(`colour ${v}`);
      const c = colors[v];
      if (c === undefined) throw new RangeError(`no RGBA for NES colour ${v}`);
      if (typeof c !== 'number') return rgba(c[0]!, c[1]!, c[2]!);
      return (c | 0xff000000) >>> 0;
    }),
  );
}

export { nesTileset, chrTileset, tileFrame, nesPalette };
