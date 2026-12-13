// Draws a VirtualPpu's picture into a render2d Stage as Stage commands, so a NES-style game
// can mix its picture with render2d drawing (or move to render2d) and get the same pixels
// as PpuRenderer.
//
// The translation:
// - Backdrop: a rect of palette entry 0 under everything.
// - Background, usually: each 256x240 nametable page decoded once into an IndexedImage
//   (colour 0 transparent, palette RAM index 1..15 otherwise) and decoded again only when
//   its bytes, the CHR or the background pattern table change; each run of lines with the
//   same scroll (a band: the whole picture, or the parts between scroll splits) draws the
//   pages it shows as images, clipped to its lines. Work is done when something changes, so
//   a GPU backend keeps its textures. With more than MAX_BANDS bands (a per-line effect):
//   one tilemap of the whole scroll plane (64x60 cells, 128x60 on a wide plane), with the
//   scroll per row as lineScrollX / lineScrollY. The left-8 clip is a clip.
// - Sprites, usually: one image command per sprite (8x16 as two), lower OAM index on top,
//   those behind the background under it. That is the PPU's picture when no line has more
//   sprites than the limit and no sprite behind the background is above (lower OAM index)
//   a sprite in front that it overlaps. Otherwise: picked line by line as the PPU does
//   (nesSpriteLine) into two IndexedImages the size of the picture, one in front of the
//   background and one behind it.
// - Colours: one Palette of the 32 palette RAM entries through the system palette, with the
//   mask's greyscale and emphasis (maskedColor).
// - Sprite-0 hit: found while picking sprites, against the background's own pixels (the
//   same tiles and scroll the tilemap draws), with PpuRenderer's rules; in sprite0Hit.
// - Sprite overflow flag: nesSpriteOverflow, as PpuRenderer; in spriteOverflow.
// - Line writes (mask, pattern table or palette from a line on): the whole frame is picked
//   line by line instead (NesLineDraw, in NesStageLines).
//
// The Stage must be the PPU's size. drawTo sets the Stage's view to (0, 0) and its clip
// to the whole picture; commands go at layers base - 2 .. base + 1 (base 0 by default).
import {
  Stage,
  IndexedImage,
  Palette,
  TileMap,
  Tileset,
  ImageFrame,
  rgba,
  tileMap,
} from '@rosie-engine/render2d';
import { VirtualPpu } from './VirtualPpu.js';
import { chrTileset, tileFrame } from './NesAssets.js';
import { nesSpriteOverflow } from './NesSpriteEval.js';
import { maskedColor } from './NesEmphasis.js';
import { NesLineDraw } from './NesStageLines.js';
import {
  PpuRenderOptions,
  newSpriteLine,
  nesSpriteLine,
  LINE_INDEX,
  LINE_BEHIND,
  LINE_ZERO,
  spritesPerLineLimit,
} from './PpuRenderer.js';

type Rgb = readonly number[];
type NesStageOptions = PpuRenderOptions & { layer?: number };

// More scroll bands than this (a per-line effect) draw the background as one tilemap.
const MAX_BANDS = 16;
const PAGE_W = 256,
  PAGE_H = 240,
  PLANE_H = 480;

const mod = (v: number, m: number) => ((v % m) + m) % m;

// One nametable page as an image, and the bytes it was decoded from.
type Page = { bytes: Uint8Array; image: IndexedImage };

class NesStageDraw {
  private chrRevision = -1;
  private tiles: Tileset | null = null;
  private map: TileMap | null = null;
  private readonly palette = new Palette(new Array<number>(32).fill(0));
  private readonly sprites = newSpriteLine();
  private front: IndexedImage | null = null;
  private behind: IndexedImage | null = null;
  // Decoded pages by physical vram offset, and what they were decoded with.
  private pages = new Map<number, Page>();
  private pageKey = '';
  private readonly lineCount = new Uint8Array(1024);
  private tileFrames: { set: Tileset; frames: ImageFrame[] } | null = null;
  // Sprites dropped by the per-line limit in the last drawTo.
  droppedSprites = 0;
  // Where sprite 0 first hit the background in the last drawTo, or null (as PpuRenderer).
  sprite0Hit: { x: number; y: number } | null = null;
  // The first line on which the sprite overflow flag was set, as PpuRenderer reports it.
  spriteOverflow: number | null = null;
  // Pages decoded so far (cache misses), for tests and tuning.
  decodedPages = 0;
  // How the last drawTo drew sprites: one image each, picked line by line, or none.
  spritePath: 'images' | 'lines' | 'none' = 'none';
  // The translator for frames with line writes, made when first needed.
  private lines: NesLineDraw | null = null;

  draw(ppu: VirtualPpu, system: readonly Rgb[], stage: Stage, o: NesStageOptions = {}): void {
    const W = ppu.width,
      H = ppu.height;
    if (stage.width !== W || stage.height !== H)
      throw new RangeError(`the Stage is ${stage.width}x${stage.height}, the PPU ${W}x${H}`);
    const base = o.layer ?? 0;
    stage.view();
    stage.clip();
    this.spriteOverflow = nesSpriteOverflow(ppu);
    if (ppu.lineWrites.length) {
      this.drawLines(ppu, system, stage, o, base);
      return;
    }
    for (let i = 0; i < 32; i++) {
      const c = maskedColor(system, ppu.palette[i]!, ppu.mask),
        v = rgba(c[0]!, c[1]!, c[2]!);
      if (this.palette.get(i) !== v) this.palette.set(i, v);
    }
    stage.rect(0, 0, W, H, this.palette.get(0), { layer: base - 2 });
    const xs = new Int32Array(H),
      ys = new Int32Array(H);
    const bgOn = ppu.mask.showBackground;
    if (bgOn) {
      for (let y = 0; y < H; y++) {
        const s = o.scanlineScroll?.(y) ?? ppu.scrollAt(y);
        xs[y] = s.x;
        ys[y] = s.y;
      }
      this.drawBackground(ppu, stage, xs, ys, base);
    }
    this.droppedSprites = 0;
    this.sprite0Hit = null;
    this.spritePath = 'none';
    if (!ppu.mask.showSprites) return;
    // Whether the background has an opaque pixel at screen (x, y).
    const bgOpaque = (x: number, y: number): boolean =>
      bgOn && (x >= 8 || ppu.mask.backgroundLeft) && bgPixel(ppu, xs[y]! + x, ys[y]! + y) !== 0;
    const perLine = spritesPerLineLimit(o.spriteLimit ?? true);
    this.spritePath = 'images';
    if (this.spriteCommands(ppu, stage, perLine, base, bgOpaque)) return;
    this.spritePath = 'lines';
    this.spriteImages(ppu, stage, perLine, base, bgOpaque);
  }

  // A frame with line writes: everything picked line by line (NesLineDraw).
  private drawLines(
    ppu: VirtualPpu,
    system: readonly Rgb[],
    stage: Stage,
    o: NesStageOptions,
    base: number,
  ): void {
    this.lines ??= new NesLineDraw();
    this.lines.draw(ppu, system, stage, spritesPerLineLimit(o.spriteLimit ?? true), base, o);
    this.droppedSprites = this.lines.droppedSprites;
    this.sprite0Hit = this.lines.sprite0Hit;
    this.spritePath = 'lines';
  }

  // The background: pages per scroll band, or one tilemap for a per-line effect.
  private drawBackground(
    ppu: VirtualPpu,
    stage: Stage,
    xs: Int32Array,
    ys: Int32Array,
    base: number,
  ): void {
    const W = ppu.width,
      H = ppu.height,
      left = ppu.mask.backgroundLeft ? 0 : 8;
    const bands: number[] = [0];
    for (let y = 1; y < H; y++)
      if (xs[y] !== xs[y - 1] || ys[y] !== ys[y - 1]) {
        bands.push(y);
        if (bands.length > MAX_BANDS) break;
      }
    if (bands.length > MAX_BANDS) {
      if (left) stage.clip(left, 0, W - left, H);
      stage.tilemap(this.tileset(ppu), this.background(ppu), {
        layer: base,
        palette: this.palette,
        paletteSize: 4,
        parallax: 0,
        lineScrollX: xs,
        lineScrollY: ys,
      });
      stage.clip();
      return;
    }
    this.checkPages(ppu);
    bands.push(H);
    for (let b = 0; b + 1 < bands.length; b++) {
      const y0 = bands[b]!,
        y1 = bands[b + 1]!;
      stage.clip(left, y0, W - left, y1 - y0);
      this.drawBand(ppu, stage, xs[y0]!, ys[y0]!, y0, y1, base);
    }
    stage.clip();
  }

  // The pages lines y0..y1-1 show with scroll (sx, sy): screen pixel (x, y) is plane
  // pixel (sx + x, sy + y), wrapping around the plane.
  private drawBand(
    ppu: VirtualPpu,
    stage: Stage,
    sx: number,
    sy: number,
    y0: number,
    y1: number,
    base: number,
  ): void {
    const W = ppu.width,
      planeW = ppu.planeWidth;
    for (let pr = 0; pr < 2; pr++)
      for (let pc = 0; pc < planeW / PAGE_W; pc++) {
        const px = mod(pc * PAGE_W - sx, planeW),
          py = mod(pr * PAGE_H - sy, PLANE_H);
        let frame: ImageFrame | null = null;
        for (const x of [px, px - planeW])
          for (const y of [py, py - PLANE_H]) {
            if (x >= W || x + PAGE_W <= 0 || y >= y1 || y + PAGE_H <= y0) continue;
            frame ??= this.page(ppu, ppu.tableAt(pc * 32, pr * 30)).image.frame();
            stage.image(frame, x, y, { palette: this.palette, layer: base, sprite: false });
          }
      }
  }

  // Forgets every page when the CHR or the background pattern table changed.
  private checkPages(ppu: VirtualPpu): void {
    const key = `${ppu.revisions.chr}/${ppu.control.backgroundTable}/${ppu.mirroring}`;
    if (key !== this.pageKey) {
      this.pages.clear();
      this.pageKey = key;
    }
  }

  // Logical nametable `table` as a decoded page: from the cache when its bytes are the same.
  private page(ppu: VirtualPpu, table: number): Page {
    const at = ppu.tableOffset(table),
      bytes = ppu.vram.subarray(at, at + 1024);
    let p = this.pages.get(at);
    // Compared each time (1 KB): vram may be written directly, without a revision.
    if (p && sameBytes(p.bytes, bytes)) return p;
    p = { bytes: bytes.slice(), image: this.decodePage(ppu, bytes) };
    this.pages.set(at, p);
    return p;
  }

  private decodePage(ppu: VirtualPpu, bytes: Uint8Array): IndexedImage {
    const img = new IndexedImage(PAGE_W, PAGE_H, undefined, { palette: this.palette });
    const px = img.indices,
      chr = ppu.chr,
      table = ppu.control.backgroundTable * 4096;
    for (let ty = 0; ty < 30; ty++)
      for (let tx = 0; tx < 32; tx++) {
        const attr = bytes[960 + (ty >> 2) * 8 + (tx >> 2)]!;
        const pal = ((attr >> ((tx & 2 ? 2 : 0) + (ty & 2 ? 4 : 0))) & 3) * 4;
        const at = table + bytes[ty * 32 + tx]! * 16;
        for (let r = 0; r < 8; r++) {
          const lo = chr[at + r]!,
            hi = chr[at + r + 8]!,
            row = (ty * 8 + r) * PAGE_W + tx * 8;
          for (let b = 0; b < 8; b++) {
            const c = ((lo >> (7 - b)) & 1) | (((hi >> (7 - b)) & 1) << 1);
            px[row + b] = c ? pal + c : 0;
          }
        }
      }
    this.decodedPages++;
    return img;
  }
  // Sprites picked line by line as the PPU does (any case), into two picture-size images.
  private spriteImages(
    ppu: VirtualPpu,
    stage: Stage,
    perLine: number,
    base: number,
    bgOpaque: (x: number, y: number) => boolean,
  ): void {
    const W = ppu.width,
      H = ppu.height;
    if (!this.front || this.front.width !== W || this.front.height !== H) {
      this.front = new IndexedImage(W, H, undefined, { palette: this.palette });
      this.behind = new IndexedImage(W, H, undefined, { palette: this.palette });
    }
    const front = this.front.indices,
      behind = this.behind!.indices,
      sp = this.sprites;
    let any = false;
    for (let y = 0; y < H; y++) {
      this.droppedSprites += nesSpriteLine(ppu, y, perLine, W, sp);
      if (!this.sprite0Hit)
        for (let x = sp.from, end = Math.min(sp.to, W - 1); x < end; x++)
          if (sp.pixels[x]! & LINE_ZERO && bgOpaque(x, y)) {
            this.sprite0Hit = { x, y };
            break;
          }
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const p = sp.pixels[x]!,
          c = p & LINE_INDEX;
        const back = (p & LINE_BEHIND) !== 0;
        front[row + x] = back ? 0 : c;
        behind[row + x] = back ? c : 0;
        if (c) any = true;
      }
    }
    if (!any) return;
    const opts = { palette: this.palette, live: true, sprite: false };
    stage.image(this.behind!.frame(), 0, 0, { ...opts, layer: base - 1 });
    stage.image(this.front.frame(), 0, 0, { ...opts, layer: base + 1 });
  }

  // Sprites as one image command each, when that is the PPU's picture: no line over the
  // limit, and no sprite behind the background above (lower OAM index) an overlapping
  // sprite in front of it. Returns false, drawing nothing, otherwise.
  private spriteCommands(
    ppu: VirtualPpu,
    stage: Stage,
    perLine: number,
    base: number,
    bgOpaque: (x: number, y: number) => boolean,
  ): boolean {
    const W = ppu.width,
      H = ppu.height,
      h = ppu.control.spriteHeight;
    if (!this.spritesFit(ppu, perLine)) return false;
    const { oam, mask } = ppu,
      frames = this.frames(ppu);
    if (!mask.spritesLeft) stage.clip(8, 0, W - 8, H);
    // Highest OAM index first, so lower ones are drawn over them in the same layer.
    for (let i = 63; i >= 0; i--) {
      const { top, left } = spriteBox(ppu, i);
      if (top >= H || top + h <= 0 || left >= W) continue;
      const tileByte = oam[i * 4 + 1]!,
        attr = oam[i * 4 + 2]!;
      const opts = {
        palette: this.palette,
        paletteOffset: 16 + (attr & 3) * 4,
        flipX: (attr & 0x40) !== 0,
        flipY: (attr & 0x80) !== 0,
        layer: attr & 0x20 ? base - 1 : base + 1,
        sprite: false,
      };
      if (h === 8) {
        stage.image(frames[ppu.control.spriteTable * 256 + tileByte]!, left, top, opts);
        continue;
      }
      const t = (tileByte & 1) * 256 + (tileByte & 0xfe);
      stage.image(frames[opts.flipY ? t + 1 : t]!, left, top, opts);
      stage.image(frames[opts.flipY ? t : t + 1]!, left, top + 8, opts);
    }
    stage.clip();
    this.sprite0Hit = sprite0Hit(ppu, bgOpaque);
    return true;
  }

  // Whether the sprites can be drawn as separate images (see spriteCommands).
  private spritesFit(ppu: VirtualPpu, perLine: number): boolean {
    const H = ppu.height,
      h = ppu.control.spriteHeight,
      oam = ppu.oam,
      count = this.lineCount;
    count.fill(0, 0, H);
    for (let i = 0; i < 64; i++) {
      const { top } = spriteBox(ppu, i);
      for (let y = Math.max(0, top), end = Math.min(H, top + h); y < end; y++)
        if (++count[y]! > perLine) return false;
    }
    for (let i = 0; i < 64; i++) {
      if (!(oam[i * 4 + 2]! & 0x20)) continue;
      const a = spriteBox(ppu, i);
      if (a.top >= H) continue;
      for (let j = i + 1; j < 64; j++) {
        if (oam[j * 4 + 2]! & 0x20) continue;
        const b = spriteBox(ppu, j);
        if (b.left < a.left + 8 && a.left < b.left + 8 && b.top < a.top + h && a.top < b.top + h)
          return false;
      }
    }
    return true;
  }

  // Frames of the 512 tiles of both pattern tables, by tile number (table * 256 + tile).
  private frames(ppu: VirtualPpu): ImageFrame[] {
    const set = this.tileset(ppu);
    if (this.tileFrames?.set !== set)
      this.tileFrames = {
        set,
        frames: Array.from({ length: 512 }, (_, n) => tileFrame(set, n + 1)),
      };
    return this.tileFrames.frames;
  }

  // Both pattern tables as 512 tiles of 8x8 (16 per row), made again when CHR changes.
  private tileset(ppu: VirtualPpu): Tileset {
    if (this.tiles && this.chrRevision === ppu.revisions.chr) return this.tiles;
    this.chrRevision = ppu.revisions.chr;
    return (this.tiles = chrTileset(ppu.chr, this.palette));
  }

  // The scroll plane's cells: tile (pattern table + tile + 1) and attribute palette. A new
  // TileMap only when something changed, so a GPU backend keeps its upload.
  private background(ppu: VirtualPpu): TileMap {
    const cols = ppu.planeWidth / 8,
      rows = 60;
    const tiles = new Uint16Array(cols * rows),
      attrs = new Uint8Array(cols * rows);
    const vram = ppu.vram,
      table = ppu.control.backgroundTable * 256 + 1;
    for (let cy = 0; cy < rows; cy++) {
      const ly = cy % 30,
        ntRow = cy >= 30 ? 2 : 0;
      for (let cx = 0; cx < cols; cx++) {
        const nt = (cx >> 6) * 4 + ntRow + ((cx >> 5) & 1),
          tx = cx & 31;
        const page = ppu.tableOffset(nt);
        const attr = vram[page + 960 + (ly >> 2) * 8 + (tx >> 2)]!;
        tiles[cy * cols + cx] = table + vram[page + ly * 32 + tx]!;
        attrs[cy * cols + cx] = (attr >> ((tx & 2 ? 2 : 0) + (ly & 2 ? 4 : 0))) & 3;
      }
    }
    const m = this.map;
    if (
      m &&
      m.width === cols &&
      m.tiles.every((v, i) => v === tiles[i]) &&
      m.attrs.every((v, i) => v === attrs[i])
    )
      return m;
    return (this.map = tileMap(cols, rows, tiles, attrs));
  }
}

// Sprite i's top-left on the picture (the PPU draws a sprite one line below its OAM Y).
function spriteBox(ppu: VirtualPpu, i: number): { top: number; left: number } {
  return {
    top: (ppu.oam[i * 4]! | (ppu.oamYHigh[i]! << 8)) + 1,
    left: ppu.oam[i * 4 + 3]! | (ppu.oamXHigh[i]! << 8),
  };
}

// Where sprite 0 first hits the background, scanning rows then columns, by PpuRenderer's
// rules (not the last column, not in a hidden left 8); for when no line drops a sprite.
function sprite0Hit(
  ppu: VirtualPpu,
  bgOpaque: (x: number, y: number) => boolean,
): { x: number; y: number } | null {
  const W = ppu.width,
    h = ppu.control.spriteHeight,
    { top, left } = spriteBox(ppu, 0);
  const tileByte = ppu.oam[1]!,
    attr = ppu.oam[2]!;
  for (let y = Math.max(0, top), end = Math.min(ppu.height, top + h); y < end; y++) {
    let row = y - top;
    if (attr & 0x80) row = h - 1 - row;
    const at =
      h === 16
        ? (tileByte & 1) * 4096 + ((tileByte & 0xfe) + (row >= 8 ? 1 : 0)) * 16 + (row & 7)
        : ppu.control.spriteTable * 4096 + tileByte * 16 + row;
    const lo = ppu.chr[at]!,
      hi = ppu.chr[at + 8]!;
    for (let px = 0; px < 8; px++) {
      const x = left + px;
      if (x >= W - 1) break;
      const bit = attr & 0x40 ? px : 7 - px;
      if (!(((lo >> bit) & 1) | ((hi >> bit) & 1))) continue;
      if (x < 8 && !ppu.mask.spritesLeft) continue;
      if (bgOpaque(x, y)) return { x, y };
    }
  }
  return null;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// Colour (0-3) of background plane pixel (wx, wy), wrapping: what the pages draw there.
function bgPixel(ppu: VirtualPpu, wx: number, wy: number): number {
  wx = mod(wx, ppu.planeWidth);
  wy = mod(wy, PLANE_H);
  const page = ppu.tableOffset(ppu.tableAt(wx >> 3, wy >> 3)),
    ly = (wy % PAGE_H) >> 3;
  const at =
      ppu.control.backgroundTable * 4096 + ppu.vram[page + ly * 32 + ((wx & 255) >> 3)]! * 16,
    r = wy & 7,
    bit = 7 - (wx & 7);
  return ((ppu.chr[at + r]! >> bit) & 1) | (((ppu.chr[at + r + 8]! >> bit) & 1) << 1);
}

export { NesStageDraw, NesStageOptions };
