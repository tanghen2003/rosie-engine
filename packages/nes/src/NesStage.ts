// Draws a VirtualPpu's picture into a render2d Stage as Stage commands, so a NES-style game
// can mix its picture with render2d drawing (or move to render2d) and get the same pixels
// as PpuRenderer.
//
// The translation:
// - Backdrop: a rect of palette entry 0 under everything.
// - Background: one tilemap of the whole scroll plane (64x60 cells, 128x60 on a wide
//   plane), its tiles an IndexedImage of both pattern tables, each cell's attribute palette
//   as the cell's palette number; the scroll per row (scroll splits, or `scanlineScroll`)
//   as lineScrollX / lineScrollY; the left-8 clip as a clip.
// - Sprites: picked line by line as the PPU does (nesSpriteLine: the per-line limit, the
//   lower OAM index winning even behind the background) into two IndexedImages the size of
//   the picture, one for sprites in front of the background and one for those behind it,
//   drawn above and below the background tilemap.
// - Colours: one Palette of the 32 palette RAM entries through the system palette.
// The tiles are made again when the CHR revision changes, the map when its cells change.
// - Sprite-0 hit: found while picking sprites, against the background's own pixels (the
//   same tiles and scroll the tilemap draws), with PpuRenderer's rules; in sprite0Hit.
//
// The Stage must be the PPU's size. drawTo sets the Stage's view to (0, 0) and its clip
// to the whole picture; commands go at layers base - 2 .. base + 1 (base 0 by default).
import {
  Stage,
  IndexedImage,
  Palette,
  TileMap,
  Tileset,
  rgba,
  tileset,
  tileMap,
} from '@rosie-engine/render2d';
import { VirtualPpu } from './VirtualPpu.js';
import {
  PpuRenderOptions,
  newSpriteLine,
  nesSpriteLine,
  spritesPerLineLimit,
} from './PpuRenderer.js';

type Rgb = readonly number[];
type NesStageOptions = PpuRenderOptions & { layer?: number };

class NesStageDraw {
  private chrRevision = -1;
  private tiles: Tileset | null = null;
  private map: TileMap | null = null;
  private readonly palette = new Palette(new Array<number>(32).fill(0));
  private readonly sprites = newSpriteLine();
  private front: IndexedImage | null = null;
  private behind: IndexedImage | null = null;
  // Sprites dropped by the per-line limit in the last drawTo.
  droppedSprites = 0;
  // Where sprite 0 first hit the background in the last drawTo, or null (as PpuRenderer).
  sprite0Hit: { x: number; y: number } | null = null;

  draw(ppu: VirtualPpu, system: readonly Rgb[], stage: Stage, o: NesStageOptions = {}): void {
    const W = ppu.width,
      H = ppu.height;
    if (stage.width !== W || stage.height !== H)
      throw new RangeError(`the Stage is ${stage.width}x${stage.height}, the PPU ${W}x${H}`);
    const base = o.layer ?? 0;
    stage.view();
    stage.clip();
    // Colours.
    for (let i = 0; i < 32; i++) {
      const c = system[ppu.palette[i]! & 0x3f]!,
        v = rgba(c[0]!, c[1]!, c[2]!);
      if (this.palette.get(i) !== v) this.palette.set(i, v);
    }
    stage.rect(0, 0, W, H, this.palette.get(0), { layer: base - 2 });
    // Background.
    const xs = new Int32Array(H),
      ys = new Int32Array(H);
    let bgTiles: Tileset | null = null,
      bgMap: TileMap | null = null;
    if (ppu.mask.showBackground) {
      for (let y = 0; y < H; y++) {
        const s = o.scanlineScroll?.(y) ?? ppu.scrollAt(y);
        xs[y] = s.x;
        ys[y] = s.y;
      }
      if (!ppu.mask.backgroundLeft) stage.clip(8, 0, W - 8, H);
      bgTiles = this.tileset(ppu);
      bgMap = this.background(ppu);
      stage.tilemap(bgTiles, bgMap, {
        layer: base,
        palette: this.palette,
        paletteSize: 4,
        parallax: 0,
        lineScrollX: xs,
        lineScrollY: ys,
      });
      stage.clip();
    }
    // Sprites.
    this.droppedSprites = 0;
    this.sprite0Hit = null;
    // Whether the background has an opaque pixel at (x, y): what the tilemap draws there.
    const bgOpaque = (x: number, y: number): boolean => {
      if (!bgTiles || !bgMap || (x < 8 && !ppu.mask.backgroundLeft)) return false;
      const pw = bgMap.width * 8;
      const wx = (((xs[y]! + x) % pw) + pw) % pw,
        wy = (((ys[y]! + y) % 480) + 480) % 480;
      const t = bgMap.tiles[(wy >> 3) * bgMap.width + (wx >> 3)]! - 1;
      const img = bgTiles.image as IndexedImage;
      return img.indices[((t >> 4) * 8 + (wy & 7)) * 128 + (t & 15) * 8 + (wx & 7)] !== 0;
    };
    if (!ppu.mask.showSprites) return;
    if (!this.front || this.front.width !== W || this.front.height !== H) {
      this.front = new IndexedImage(W, H, undefined, { palette: this.palette });
      this.behind = new IndexedImage(W, H, undefined, { palette: this.palette });
    }
    const front = this.front.indices,
      behind = this.behind!.indices,
      sp = this.sprites,
      perLine = spritesPerLineLimit(o.spriteLimit ?? true);
    let any = false;
    for (let y = 0; y < H; y++) {
      this.droppedSprites += nesSpriteLine(ppu, y, perLine, W, sp);
      if (!this.sprite0Hit && bgTiles)
        for (let x = 0; x < W - 1; x++)
          if (sp.zero[x] && bgOpaque(x, y)) {
            this.sprite0Hit = { x, y };
            break;
          }
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const c = sp.index[x]!;
        const back = sp.behind[x] === 1;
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

  // Both pattern tables as 512 tiles of 8x8 (16 per row), made again when CHR changes.
  private tileset(ppu: VirtualPpu): Tileset {
    if (this.tiles && this.chrRevision === ppu.revisions.chr) return this.tiles;
    const img = new IndexedImage(128, 256, undefined, { palette: this.palette });
    const chr = ppu.chr,
      px = img.indices;
    for (let t = 0; t < 512; t++) {
      const ox = (t & 15) * 8,
        oy = (t >> 4) * 8;
      for (let r = 0; r < 8; r++) {
        const lo = chr[t * 16 + r]!,
          hi = chr[t * 16 + r + 8]!;
        for (let b = 0; b < 8; b++)
          px[(oy + r) * 128 + ox + b] = ((lo >> (7 - b)) & 1) | (((hi >> (7 - b)) & 1) << 1);
      }
    }
    this.chrRevision = ppu.revisions.chr;
    return (this.tiles = tileset(img, 8));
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

export { NesStageDraw, NesStageOptions };
