// stageToNes: the other direction of NesStageDraw. It turns a finished render2d frame into
// VirtualPpu state (CHR, nametables, attributes, palette RAM, OAM, scroll and splits) that
// PpuRenderer draws to the same pixels, or says why the NES cannot show that frame.
//
// It is the check behind STYLE_NES_STRICT: a frame that keeps to that style should convert,
// and tests draw both and compare every pixel. The reasons it gives for a frame that does
// not convert name what a style rule does not (yet) catch.
//
// What converts (a 256x240 Stage, read through stage.frame()):
// - The background colour: palette RAM 0 (the backdrop).
// - At most one tilemap: an indexed tileset of 8-pixel tiles (index 0 transparent, indices
//   0..3), runs of 4 colours, cell palettes landing on runs 0..3, scroll and lineScroll.
//   The cells that show go into a 512x480 plane of four nametables (four-screen
//   mirroring) at their world position modulo the plane; per-row scroll becomes scroll
//   splits. Flipped cells become tiles of their own (the NES background cannot flip).
//   Each 16x16 block of the plane takes one palette (the attribute byte).
// - Images drawn as sprites: indexed, 8x8 or 8x16, palette runs 4..7, alpha 16, not
//   turned or scaled, flips baked into the pattern. With any 8x16 image the PPU uses 8x16
//   sprites and 8x8 images get an empty lower half. OAM order is front-most first, so the
//   NES's sprite priority matches the draw order; images below the tilemap are behind it.
// - A clip of the whole picture, or of all but its left 8 columns (the PPU's left masks).
// Colours go through the frame's palette rule first, as the Stage's picture does (with
// STYLE_NES's, any colour becomes the nearest NES colour); then they must be NES system
// palette colours (NES_COLORS). Images drawn with alpha 0 still take an OAM entry, as they
// count for the Stage's sprite limits.
import {
  IndexedImage,
  PaletteMap,
  visibleCells,
  type Stage,
  type ImageCommand,
  type TilemapCommand,
  type Clip,
} from '@rosie-engine/render2d';
import { VirtualPpu } from './VirtualPpu.js';
import { NES_COLORS } from './NesStyle.js';

type Rgb = readonly number[];
type StageToNesResult =
  { ok: true; ppu: VirtualPpu } | { ok: false; reasons: string[]; ppu?: undefined };

// NES_COLORS as the [r, g, b] list PpuRenderer and NesConsole take.
const NES_SYSTEM_PALETTE: readonly Rgb[] = NES_COLORS.map((c) => [
  c & 255,
  (c >>> 8) & 255,
  (c >>> 16) & 255,
]);

const W = 256,
  H = 240;
const mod = (v: number, m: number) => ((v % m) + m) % m;

type Frame = ReturnType<Stage['frame']>;
type Kind = 'tiles' | 'sprites';
type OamEntry = { x: number; y: number; tile: number; attr: number };
type SpriteAt = { c: ImageCommand; at: number };

// What one conversion shares: the PPU it fills, the reasons so far, palette RAM and which
// draws hide the left 8 columns.
interface Conversion {
  ppu: VirtualPpu;
  no: (r: string) => void;
  setRam: (entry: number, color: number, what: string) => void;
  clipOk: (c: Clip, kind: Kind, what: string) => boolean;
  ram: Int16Array;
  left: { tiles: boolean; sprites: boolean; seenTiles: boolean; seenSprites: boolean };
}

// The key of an 8x8 pattern with every index 0.
const BLANK = '0'.repeat(64);

function stageToNes(stage: Stage): StageToNesResult {
  if (stage.width !== W || stage.height !== H)
    return { ok: false, reasons: [`the picture is ${stage.width}x${stage.height}, not 256x240`] };
  const f = stage.frame();
  const reasons = new Set<string>();
  const cv = newConversion(f, reasons);
  cv.setRam(0, f.background, 'the background');
  if (f.backgroundLines) cv.no('lineBackground: the NES has one backdrop colour');
  if (f.palette === 'bgr555') cv.no('the bgr555 palette rule');

  const { map, mapAt, sprites } = sortCommands(f, cv.no);
  if (map) writeBackground(cv, map);
  cv.ppu.mask.backgroundLeft = cv.left.tiles;
  writeSprites(cv, sprites, mapAt);

  const ram = cv.ram;
  for (let i = 0; i < 32; i++) if (ram[i]! >= 0) cv.ppu.write(0x3f00 + i, ram[i]!);
  if (reasons.size) return { ok: false, reasons: [...reasons] };
  return { ok: true, ppu: cv.ppu };
}

// Starts a conversion: an empty four-screen PPU, setRam (each palette RAM entry set once, to
// an NES colour, after the frame's palette rule) and the clip check.
function newConversion(f: Frame, reasons: Set<string>): Conversion {
  const no = (r: string) => void reasons.add(r);
  // Palette RAM: entry -> NES colour index, set once.
  const nesIndex = new Map<number, number>();
  NES_COLORS.forEach((c, i) => {
    if (!nesIndex.has(c)) nesIndex.set(c, i);
  });
  const ram = new Int16Array(32).fill(-1);
  const pm = Array.isArray(f.palette) ? new PaletteMap(f.palette) : null;
  const setRam = (entry: number, color: number, what: string) => {
    const shown = pm ? pm.map(color) : color;
    const n = shown >>> 24 === 0xff ? nesIndex.get(shown >>> 0) : undefined;
    if (n === undefined) return no(`${what}: colour ${hex(color)} is not an NES colour`);
    if (ram[entry]! >= 0 && ram[entry] !== n)
      return no(`palette RAM ${entry}: two draws need different colours there`);
    ram[entry] = n;
  };

  const left = { tiles: true, sprites: true, seenTiles: false, seenSprites: false };
  const clipOk = (c: Clip, kind: Kind, what: string): boolean => {
    if (c.y0 !== 0 || c.y1 !== H || c.x1 !== W || (c.x0 !== 0 && c.x0 !== 8)) {
      no(`${what} with a clip the NES cannot make (only the left 8 columns can be hidden)`);
      return false;
    }
    const show = c.x0 === 0,
      seen = kind === 'tiles' ? 'seenTiles' : 'seenSprites';
    if (left[seen] && left[kind] !== show)
      no(
        `${what}: some ${kind === 'tiles' ? 'tilemaps' : 'sprites'} hide the left 8 columns, some do not`,
      );
    left[seen] = true;
    left[kind] = show;
    return true;
  };
  return { ppu: new VirtualPpu('four'), no, setRam, clipOk, ram, left };
}

// Sorts the commands into the tilemap and the sprites, and names the ones the NES cannot draw.
function sortCommands(
  f: Frame,
  no: (r: string) => void,
): { map: TilemapCommand | null; mapAt: number; sprites: SpriteAt[] } {
  let map: TilemapCommand | null = null,
    mapAt = -1;
  const sprites: SpriteAt[] = [];
  for (let at = 0; at < f.commands.length; at++) {
    const c = f.commands[at]!;
    if (c.clip.x0 >= c.clip.x1 || c.clip.y0 >= c.clip.y1) continue; // draws nothing
    if (c.screen !== 0 || c.math || c.mosaic !== 1 || c.window)
      no(`${c.kind}: colour math, sub screen, mosaic or windows`);
    if (c.kind === 'rect' || c.kind === 'line')
      no(`${c.kind}: the NES draws only tiles and sprites`);
    else if (c.kind === 'tilemap') {
      if (map) no('more than one tilemap: the NES has one background');
      else {
        map = c;
        mapAt = at;
      }
    } else sprites.push({ c, at });
  }
  return { map, mapAt, sprites };
}

// Checks the tilemap and, if the NES can show it, fills the background from it.
function writeBackground(cv: Conversion, m: TilemapCommand): void {
  const { ppu, no } = cv;
  ppu.mask.showBackground = true;
  cv.clipOk(m.clip, 'tiles', 'the tilemap');
  const ts = m.tileset,
    img = ts.image;
  if (m.cells !== 0) no('a tilemap frontLayer: NES background tiles have no priority bit');
  if (m.affine) no('an affine tilemap');
  if (m.rows) no('paletteLines');
  if (!(img instanceof IndexedImage) || !m.colors)
    no('an RGBA tileset: the NES needs indexed tiles');
  else if (ts.size !== 8) no(`${ts.size}-pixel tiles: the NES's are 8`);
  else if (!img.transparentZero) no('a tileset whose index 0 is opaque');
  else if (m.paletteSize !== 4) no(`paletteSize ${m.paletteSize}: NES palettes are 4 colours`);
  else fillPlane(m, img, ppu, cv.setRam, no);
}

// Writes the sprites: OAM front-most first, so the NES's sprite priority matches the draw
// order, their patterns in the sprite table and palette RAM 16..31.
function writeSprites(cv: Conversion, sprites: SpriteAt[], mapAt: number): void {
  const { ppu, no } = cv;
  sprites.sort((a, b) => b.at - a.at); // front-most first
  // Images the clip hides entirely show nothing and take no OAM entry (the Stage does not
  // count them for its sprite limits either).
  const shown = sprites.filter(
    ({ c }) =>
      c.y < c.clip.y1 &&
      c.x < c.clip.x1 &&
      c.y + c.frame.h > c.clip.y0 &&
      c.x + c.frame.w > c.clip.x0,
  );
  const tall = shown.some(({ c }) => c.frame.h === 16);
  const rows = tall ? 16 : 8;
  ppu.control.spriteHeight = rows;
  ppu.control.backgroundTable = 0;
  ppu.control.spriteTable = 1;
  const patterns = new Map<string, number>();
  const oam: OamEntry[] = [];
  const oamCmd: ImageCommand[] = [];
  let kept = 0;
  for (const { c, at } of shown) {
    const what = `a sprite at (${c.x}, ${c.y})`;
    if (kept === 64) {
      if (!fullySkipped(c)) no('more than 64 sprites');
      continue;
    }
    kept++;
    const pal = spritePalette(cv, c, what);
    if (pal < 0) continue;
    const px = spritePixels(cv, c, pal, rows, what);
    const key = px.join('');
    let tile = patterns.get(key);
    if (tile === undefined) {
      tile = patterns.size;
      patterns.set(key, tile);
      if (tall ? tile < 128 : tile < 256) writePattern(ppu.chr, 4096 + tile * (rows * 2), px, rows);
    }
    oamCmd.push(c);
    oam.push({
      x: c.x,
      y: c.y - 1,
      tile: tall ? tile * 2 + 1 : tile,
      attr: pal | (at < mapAt ? 0x20 : 0),
    });
  }
  if (patterns.size > (tall ? 128 : 256))
    no(`${patterns.size} different sprite patterns; the sprite table holds ${tall ? 128 : 256}`);
  ppu.mask.showSprites = true;
  ppu.mask.spritesLeft = cv.left.sprites;
  ppu.setOamEntries(oam.map((e, slot) => ({ ...e, slot })));
  checkSpriteRows(no, oam, oamCmd, rows);
}

// Checks one image as an NES sprite. Gives its sprite palette (0..3), or -1 when it cannot
// be one at all.
function spritePalette(cv: Conversion, c: ImageCommand, what: string): number {
  const { no } = cv;
  if (!c.sprite) {
    no(`${what} drawn with sprite: false (text and plain images are not NES sprites)`);
    return -1;
  }
  const { image, w, h } = c.frame;
  if (!(image instanceof IndexedImage) || !c.colors) {
    no(`${what}: an RGBA image; NES sprites are indexed`);
    return -1;
  }
  if (w !== 8 || (h !== 8 && h !== 16)) {
    no(`${what}: ${w}x${h}; NES sprites are 8x8 or 8x16`);
    return -1;
  }
  const blank = c.alpha === 0;
  if (
    c.angle % 4096 !== 0 ||
    c.scale !== 256 ||
    (c.alpha !== 16 && !blank) ||
    c.tint !== undefined
  ) {
    no(`${what}: turned, scaled, see-through or tinted`);
    return -1;
  }
  if (!image.transparentZero) no(`${what}: index 0 is opaque`);
  if (c.rows) no('paletteLines');
  if (c.x < 0) no(`${what}: partly off the left edge (sprite X is 0..255)`);
  if (c.y < 1) no(`${what}: on row 0 or above (the NES shows sprites from row 1)`);
  cv.clipOk(c.clip, 'sprites', what);
  if (c.offset % 4 !== 0 || c.offset < 16 || c.offset > 28) {
    no(`${what}: palette offset ${c.offset}; NES sprites use runs 4..7 (16, 20, 24, 28)`);
    return -1;
  }
  return (c.offset >> 2) - 4;
}

// The pattern of a sprite spritePalette accepted, 8 x rows, flips baked in. Sets the palette
// RAM entries its indices use.
function spritePixels(
  cv: Conversion,
  c: ImageCommand,
  pal: number,
  rows: number,
  what: string,
): Uint8Array {
  const { sx, sy, h } = c.frame;
  const image = c.frame.image as IndexedImage,
    colors = c.colors!;
  const blank = c.alpha === 0;
  const px = new Uint8Array(8 * rows);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < 8; x++) {
      const fx = c.flipX ? 7 - x : x,
        fy = c.flipY ? h - 1 - y : y;
      let i = blank ? 0 : image.indices[(sy + fy) * image.width + sx + fx]!;
      if (c.limit < 256) i %= c.limit;
      if (i > 3) {
        cv.no(`${what}: index ${i}; NES sprites use 0..3`);
        i = 0;
      }
      if (i) cv.setRam(0x10 + pal * 4 + i, colors[(c.offset + i) & 255]!, what);
      px[y * 8 + x] = i;
    }
  return px;
}

// Sprites past 8 on a row: the NES drops them in OAM order; the frame must have dropped the
// same rows (spritesPerLine, enforce, 8, no flicker).
function checkSpriteRows(
  no: (r: string) => void,
  oam: OamEntry[],
  oamCmd: ImageCommand[],
  rows: number,
): void {
  const count = new Uint8Array(H + 16);
  for (let k = 0; k < oam.length; k++) {
    const c = oamCmd[k]!,
      top = oam[k]!.y + 1;
    for (let r = 0; r < rows; r++) {
      const y = top + r;
      if (y < 0 || y >= H) continue;
      const nesDrops = ++count[y]! > 8;
      if (r >= c.frame.h) continue; // padding below an 8x8 sprite: nothing to show
      const s = c.skip,
        i = y - c.skipFrom;
      const dropped = !!s && i >= 0 && i < s.length && s[i] === 1;
      if (nesDrops !== dropped) {
        no(`row ${y}: more than 8 sprites, and the frame does not drop the ones the NES drops`);
        break;
      }
    }
  }
}

// Fills nametables, attributes, background CHR, palette RAM 0..15 and scroll from the cells
// the tilemap shows.
function fillPlane(
  m: TilemapCommand,
  img: IndexedImage,
  ppu: VirtualPpu,
  setRam: (entry: number, color: number, what: string) => void,
  no: (r: string) => void,
): void {
  const { attrs } = m.map;
  const colors = m.colors!;
  // Plane: tile pattern number per cell (-1: not shown yet) and palette per 16x16 block.
  const plane = new Int32Array(64 * 60).fill(-1);
  const block = new Int8Array(32 * 30).fill(-1);
  const { patterns, blankTile, patternFor } = backgroundPatterns(m, img, ppu.chr, no);
  const splits = scrollSplits(m, ppu);
  visibleCells(m, (cell, cx, cy) => {
    const p = cell < 0 ? blankTile() : patternFor(cell);
    const pcx = mod(cx, 64),
      pcy = mod(cy, 60);
    const at = pcy * 64 + pcx;
    if (plane[at]! >= 0 && plane[at] !== p) {
      no('the tilemap shows more than a 512x480 plane holds (two cells land on one)');
      return;
    }
    plane[at] = p;
    if (p === patterns.get(BLANK)) return; // an empty tile: any palette
    const a = attrs[cell]!;
    const p4 = a & 15;
    const run = m.paletteCount
      ? ((Math.floor(m.offset / 4) + p4) % m.paletteCount) * 4
      : m.offset + p4 * 4;
    if (run % 4 !== 0 || run > 12) {
      no(`a cell drawn with colours ${run}..${run + 3}; NES background palettes are runs 0..3`);
      return;
    }
    const b = (pcy >> 1) * 32 + (pcx >> 1);
    if (block[b]! >= 0 && block[b] !== run >> 2) {
      no('a 16x16 block of the plane needs two palettes (paletteBlock, aligned to the plane)');
      return;
    }
    block[b] = run >> 2;
    for (let i = 1; i < 4; i++) setRam(run + i, colors[(run + i) & 255]!, 'the tilemap');
  });
  if (patterns.size > 256)
    no(
      `${patterns.size} different background tiles (flips and the empty one count); the pattern table holds 256`,
    );
  ppu.setScrollSplits(splits);
  writeNametables(ppu, plane, block);
}

// The background's tile patterns: patternFor gives a cell's pattern number (the same pixels
// share one; a flipped cell gets one of its own) and writes new ones to CHR while they fit.
function backgroundPatterns(
  m: TilemapCommand,
  img: IndexedImage,
  chr: Uint8Array,
  no: (r: string) => void,
) {
  const { tiles: cellTiles, attrs } = m.map;
  const { columns, count } = m.tileset;
  const patterns = new Map<string, number>();
  // A pattern's tile number: the same pixels share one.
  const alloc = (px: Uint8Array, key = px.join('')): number => {
    let p = patterns.get(key);
    if (p === undefined) {
      p = patterns.size;
      patterns.set(key, p);
      if (p < 256) writePattern(chr, p * 16, px, 8);
    }
    return p;
  };
  const blankTile = () => alloc(new Uint8Array(64), BLANK);
  const patternOf = new Map<number, number>(); // tile id * 4 + flips -> pattern
  const patternFor = (cell: number): number => {
    const id = cellTiles[cell]!,
      a = attrs[cell]!;
    if (!id || id > count) return blankTile();
    const key = id * 4 + (a & 0x10 ? 1 : 0) + (a & 0x20 ? 2 : 0);
    let p = patternOf.get(key);
    if (p !== undefined) return p;
    const t = id - 1,
      ox = (t % columns) * 8,
      oy = Math.floor(t / columns) * 8;
    const px = new Uint8Array(64);
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const fx = a & 0x10 ? 7 - x : x,
          fy = a & 0x20 ? 7 - y : y;
        let i = img.indices[(oy + fy) * img.width + ox + fx]!;
        if (m.limit < 256) i %= m.limit;
        if (i > 3) {
          no(`tile ${id}: index ${i}; NES tiles use 0..3`);
          i = 0;
        }
        px[y * 8 + x] = i;
      }
    p = alloc(px);
    patternOf.set(key, p);
    return p;
  };
  return { patterns, blankTile, patternFor };
}

// Sets the scroll of line 0 and gives the scroll splits for the lines whose scroll differs
// from the line above (per-row scroll), all modulo the 512x480 plane.
function scrollSplits(
  m: TilemapCommand,
  ppu: VirtualPpu,
): { line: number; x: number; y: number }[] {
  const splits: { line: number; x: number; y: number }[] = [];
  let lastX = 0,
    lastY = 0;
  for (let y = 0; y < H; y++) {
    const sx = m.scrollX + (m.lineX ? m.lineX[y]! : 0),
      sy = m.scrollY + (m.lineY ? m.lineY[y]! : 0);
    const px = mod(sx, 512),
      py = mod(sy, 480);
    if (y === 0) ppu.setScroll(px, py);
    else if (px !== lastX || py !== lastY) splits.push({ line: y, x: px, y: py });
    lastX = px;
    lastY = py;
  }
  return splits;
}

// Writes nametables 0 1 / 2 3 from the plane: tiles, then attribute bytes from the block
// palettes.
function writeNametables(ppu: VirtualPpu, plane: Int32Array, block: Int8Array): void {
  for (let t = 0; t < 4; t++) {
    const bytes = new Uint8Array(1024);
    const tx0 = (t & 1) * 32,
      ty0 = (t >> 1) * 30;
    for (let ty = 0; ty < 30; ty++)
      for (let tx = 0; tx < 32; tx++) {
        const p = plane[(ty0 + ty) * 64 + tx0 + tx]!;
        bytes[ty * 32 + tx] = p >= 0 && p < 256 ? p : 0;
        const pal = block[((ty0 + ty) >> 1) * 32 + ((tx0 + tx) >> 1)]!;
        if (pal > 0)
          bytes[960 + (ty >> 2) * 8 + (tx >> 2)]! |= pal << ((tx & 2 ? 2 : 0) + (ty & 2 ? 4 : 0));
      }
    ppu.writeTable(t, 0, bytes);
  }
}

// Writes an 8-wide pattern of 2-bit indices as NES CHR: per 8 rows, 8 low-bit bytes then 8
// high-bit bytes.
function writePattern(chr: Uint8Array, at: number, px: Uint8Array, rows: number): void {
  for (let y = 0; y < rows; y++) {
    let lo = 0,
      hi = 0;
    for (let x = 0; x < 8; x++) {
      const i = px[y * 8 + x]!;
      lo |= (i & 1) << (7 - x);
      hi |= (i >> 1) << (7 - x);
    }
    const base = at + (y >> 3) * 16 + (y & 7);
    chr[base] = lo;
    chr[base + 8] = hi;
  }
}

function fullySkipped(c: ImageCommand): boolean {
  return !!c.skip && c.skip.every((v) => v === 1);
}

const hex = (c: number) =>
  '#' +
  [c & 255, (c >>> 8) & 255, (c >>> 16) & 255].map((v) => v.toString(16).padStart(2, '0')).join('');

export { stageToNes, StageToNesResult, NES_SYSTEM_PALETTE };
