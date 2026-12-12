// Draws a VirtualSnesPpu's picture into a render2d Stage as Stage commands, with the same
// pixels as SnesRenderer, so a SNES-style game can mix its picture with render2d drawing
// (or move to render2d).
//
// The translation:
// - Depth: the mode's priority order (snesDepthTable) becomes Stage layers base + depth;
//   tiles with the priority bit go to their own layer through `frontLayer`.
// - Backgrounds: one tilemap per BG, its tiles an IndexedImage of 1024 tiles decoded from
//   VRAM at the layer's tile address and depth (16x16 tiles become four 8x8 cells), each
//   entry's palette, flips and priority as cell attributes. Mode 7: an affine tilemap of
//   the 128x128 plane, with the Mode 7 registers as the matrix, centre, scroll and outside
//   setting.
// - Sprites: picked line by line as the PPU does (snesSpriteLine: 32 sprites and 34 slivers
//   per line, lower OAM index first) into IndexedImages the size of the picture, one per
//   priority, split by palettes 0-3 / 4-7 (only 4-7 take part in colour math).
// - Backdrop: rects of CGRAM 0 under everything, on the main screen.
// - Main / sub screens, colour math (5-bit, like the SNES), fixed colour, brightness and
//   force blank, mosaic, windows and the colour window: the Stage's composite options.
// - HDMA: scroll as lineScrollX / Y, Mode 7 matrices as affineLines, CGRAM writes as
//   paletteLines, the fixed colour and brightness per row, window spans per row; main /
//   sub screen changes split a layer's commands into runs of rows (clips).
// Tiles are decoded again when the VRAM revision changes, maps when their cells change.
// Known difference: with mosaic, a change by HDMA of a mosaic layer's scroll or Mode 7
// matrix inside a mosaic block (or a main / sub change there) can show different rows.
//
// The Stage must be the PPU's size. drawTo sets the Stage's view to (0, 0), its clip to
// the whole picture, its window spans and its composite settings; commands go at layers
// base .. base + 12 (base 0 by default).
import {
  Stage,
  IndexedImage,
  Palette,
  TileMap,
  Tileset,
  WindowUse,
  rgba,
  tileset,
  tileMap,
  tileAttr,
  paletteLines,
} from '@rosie-engine/render2d';
import { VirtualSnesPpu, LayerWindow, mapEntries } from './VirtualSnesPpu.js';
import { expand5 } from './SnesColor.js';
import {
  SnesRenderOptions,
  snesDepthTable,
  SNES_LAYER_BPP,
  snesLineLimits,
  snesSpriteLine,
  newSnesSpriteLine,
} from './SnesRenderer.js';

type SnesStageOptions = Omit<SnesRenderOptions, 'colors'> & { layer?: number };

const rgb555 = (c: number) => rgba(expand5(c), expand5(c >> 5), expand5(c >> 10));
const s13 = (v: number) => ((v & 0x1fff) ^ 0x1000) - 0x1000;
const clip10 = (v: number) => (v & 0x2000 ? v | ~0x3ff : v & 0x3ff);

function windowUse(w: LayerWindow): WindowUse | undefined {
  if (!w.w1 && !w.w2) return undefined;
  return {
    w1: w.w1 ? (w.w1Invert ? 'outside' : 'inside') : undefined,
    w2: w.w2 ? (w.w2Invert ? 'outside' : 'inside') : undefined,
    logic: w.logic,
  };
}

// The registers HDMA can change, one value per picture row.
type Rows = {
  scrollX: Int32Array[];
  scrollY: Int32Array[];
  fixed: number[];
  bright: number[];
  main: Uint8Array;
  sub: Uint8Array;
  matrices: [number, number, number, number][] | null;
  spans: [{ left: number; right: number }[], { left: number; right: number }[]];
  backdrop: Uint16Array;
  cgram: { line: number; index: number; color: number }[];
};

// The tilemap options every BG layer of one draw shares.
type LayerCommon = {
  layer: number;
  palette: Palette;
  paletteLines: ReturnType<typeof paletteLines> | undefined;
  parallax: number;
  mosaic: number;
};

// What the steps of one draw share: the PPU and Stage, the HDMA rows and the depth table.
type DrawState = {
  ppu: VirtualSnesPpu;
  stage: Stage;
  rows: Rows;
  lines: ReturnType<typeof paletteLines> | undefined;
  depth: Int8Array;
  base: number;
  hide: number;
  useSub: boolean;
};

class SnesStageDraw {
  // Sprites and slivers dropped by the per-line limits in the last drawTo.
  droppedSprites = 0;
  private readonly palette = new Palette(new Array<number>(256).fill(0));
  private readonly tiles = new Map<string, { revision: number; tiles: Tileset }>();
  private readonly maps: (TileMap | null)[] = [null, null, null, null];
  private mode7: { revision: number; tiles: Tileset; map: TileMap } | null = null;
  private planes: IndexedImage[] = [];
  private readonly line = newSnesSpriteLine();

  draw(ppu: VirtualSnesPpu, stage: Stage, o: SnesStageOptions = {}): void {
    const W = ppu.width,
      H = ppu.height;
    if (stage.width !== W || stage.height !== H)
      throw new RangeError(`the Stage is ${stage.width}x${stage.height}, the PPU ${W}x${H}`);
    stage.view();
    stage.clip();
    for (let i = 0; i < 256; i++) {
      const v = rgb555(ppu.cgram[i]!);
      if (this.palette.get(i) !== v) this.palette.set(i, v);
    }
    const rows = this.rows(ppu);
    const math = ppu.colorMath;
    const d: DrawState = {
      ppu,
      stage,
      rows,
      lines: rows.cgram.length ? paletteLines(rows.cgram) : undefined,
      depth: snesDepthTable(ppu.mode, ppu.bg3Priority),
      base: o.layer ?? 0,
      hide: o.hideLayers ?? 0,
      useSub: math.subScreen && math.layers !== 0,
    };
    this.composite(d);
    this.backdrop(d);
    this.backgrounds(d);
    this.sprites(d, o);
  }

  // Composite: math, brightness, colour window, spans.
  private composite(d: DrawState): void {
    const { ppu, stage, rows } = d;
    const math = ppu.colorMath,
      win = ppu.window;
    stage.composite({
      math: math.layers
        ? {
            mode: math.subtract ? 'subtract' : 'add',
            half: math.half,
            with: d.useSub ? 'sub' : 'fixed',
            fixedLines: rows.fixed.map(rgb555),
          }
        : null,
      brightness: ppu.forceBlank ? 0 : rows.bright,
      bits: 5,
      colorWindow: { ...windowUse(win.layers[5]), clip: win.clip, prevent: win.prevent },
    });
    if (win.layers.some((l) => l.w1 || l.w2)) stage.windowSpans(rows.spans[0], rows.spans[1]);
  }

  // Backdrop: runs of rows with one colour.
  private backdrop(d: DrawState): void {
    const W = d.ppu.width,
      H = d.ppu.height,
      backdrop = d.rows.backdrop,
      math = d.ppu.colorMath;
    for (let y0 = 0; y0 < H;) {
      let y1 = y0 + 1;
      while (y1 < H && backdrop[y1] === backdrop[y0]) y1++;
      d.stage.rect(0, y0, W, y1 - y0, rgb555(backdrop[y0]!), {
        layer: d.base,
        math: (math.layers & 32) !== 0,
      });
      y0 = y1;
    }
  }

  // Draws `add` once per run of rows where the layer is on the same screens, with each
  // screen's window.
  private perScreens(d: DrawState, bit: number, add: (o: object) => void): void {
    const { ppu, stage, rows, hide, useSub } = d;
    const W = ppu.width,
      H = ppu.height,
      win = ppu.window,
      math = ppu.colorMath;
    const use = windowUse(win.layers[31 - Math.clz32(bit)]!);
    const mainWin = win.main & bit ? use : undefined,
      subWin = win.sub & bit ? use : undefined;
    const on = (y: number) =>
      hide & bit ? 0 : (rows.main[y]! & bit ? 1 : 0) | (useSub && rows.sub[y]! & bit ? 2 : 0);
    for (let y0 = 0; y0 < H;) {
      const s = on(y0);
      let y1 = y0 + 1;
      while (y1 < H && on(y1) === s) y1++;
      if (s) {
        stage.clip(0, y0, W, y1 - y0);
        const m = (math.layers & bit) !== 0;
        if (s === 3 && mainWin === subWin) add({ screen: 'both', window: mainWin, math: m });
        else {
          if (s & 1) add({ screen: 'main', window: mainWin, math: m });
          if (s & 2) add({ screen: 'sub', window: subWin, math: m });
        }
      }
      y0 = y1;
    }
    stage.clip();
  }

  // Backgrounds: one tilemap per BG the mode has, or the Mode 7 plane.
  private backgrounds(d: DrawState): void {
    const { ppu, stage, rows, depth } = d;
    const bpp = SNES_LAYER_BPP[ppu.mode];
    const mosaic = Math.max(1, Math.min(16, Math.trunc(ppu.mosaicSize)));
    for (let l = 0; l < 4; l++) {
      if (!bpp[l]) continue;
      const layer = ppu.bg[l]!;
      const common: LayerCommon = {
        layer: d.base + depth[l * 2]!,
        palette: this.palette,
        paletteLines: d.lines,
        parallax: 0,
        mosaic: layer.mosaic ? mosaic : 1,
      };
      if (ppu.mode === 7) {
        this.mode7Layer(d, common);
        continue;
      }
      const tiles = this.bgTiles(ppu, layer.chars, bpp[l]!),
        map = this.bgMap(ppu, l, bpp[l]!);
      const front = depth[l * 2 + 1]!;
      this.perScreens(d, 1 << l, (s) =>
        stage.tilemap(tiles, map, {
          ...common,
          ...s,
          paletteSize: bpp[l] === 2 ? 4 : bpp[l] === 4 ? 16 : 256,
          paletteOffset: ppu.mode === 0 ? l * 32 : 0,
          frontLayer: d.base + front,
          lineScrollX: rows.scrollX[l],
          lineScrollY: rows.scrollY[l],
        }),
      );
    }
  }

  // Mode 7: an affine tilemap of the 128x128 plane, the registers as its matrix.
  private mode7Layer(d: DrawState, common: LayerCommon): void {
    const { ppu, stage, rows } = d;
    const m = ppu.mode7,
      cx = s13(m.centerX),
      cy = s13(m.centerY);
    const plane = this.mode7Plane(ppu);
    this.perScreens(d, 1, (s) =>
      stage.tilemap(plane.tiles, plane.map, {
        ...common,
        ...s,
        paletteSize: 256,
        scrollX: cx + clip10(s13(m.scrollX) - cx),
        scrollY: cy + clip10(s13(m.scrollY) - cy),
        affine: {
          a: m.a,
          b: m.b,
          c: m.c,
          d: m.d,
          centerX: cx,
          centerY: cy,
          outside: m.wrap === 'repeat' ? 'wrap' : m.wrap === 'clear' ? 'clear' : 1,
          flipX: m.flipX,
          flipY: m.flipY,
          flipHeight: ppu.tall ? ppu.height : 256,
        },
        affineLines: rows.matrices ?? undefined,
      }),
    );
  }

  // Sprites: planes per priority and colour-math eligibility.
  private sprites(d: DrawState, o: SnesStageOptions): void {
    const used = this.spritePlanes(d, o);
    for (let k = 0; k < 8; k++) {
      if (!used[k]) continue;
      const mathOk = (k & 1) === 1;
      this.perScreens(d, 16, (s) =>
        d.stage.image(this.planes[k]!.frame(), 0, 0, {
          ...s,
          math: (s as { math: boolean }).math && mathOk,
          layer: d.base + d.depth[8 + (k >> 1)]!,
          palette: this.palette,
          paletteLines: d.lines,
          live: true,
          sprite: false,
        }),
      );
    }
  }

  // Picks the sprites line by line into the eight planes (priority x palettes 0-3 / 4-7).
  // Gives which planes have any pixel.
  private spritePlanes(d: DrawState, o: SnesStageOptions): boolean[] {
    const { ppu, rows, hide } = d;
    const W = ppu.width,
      H = ppu.height;
    this.droppedSprites = 0;
    const limits = snesLineLimits(o.spriteLimit ?? true);
    if (this.planes.length === 0 || this.planes[0]!.width !== W || this.planes[0]!.height !== H)
      this.planes = Array.from(
        { length: 8 },
        () => new IndexedImage(W, H, undefined, { palette: this.palette }),
      );
    const used = new Array<boolean>(8).fill(false);
    for (const p of this.planes) p.indices.fill(0);
    const sp = this.line;
    for (let y = 0; y < H; y++) {
      if (!((rows.main[y]! | rows.sub[y]!) & ~hide & 16)) continue;
      this.droppedSprites += snesSpriteLine(ppu, y, limits, W, sp);
      for (let x = 0; x < W; x++) {
        const c = sp.index[x]!;
        if (!c) continue;
        const k = sp.prio[x]! * 2 + (c >= 192 ? 1 : 0);
        this.planes[k]!.indices[y * W + x] = c;
        used[k] = true;
      }
    }
    return used;
  }

  // Applies HDMA row by row, as SnesRenderer does.
  private rows(ppu: VirtualSnesPpu): Rows {
    const H = ppu.height;
    const r: Rows = {
      scrollX: [0, 1, 2, 3].map(() => new Int32Array(H)),
      scrollY: [0, 1, 2, 3].map(() => new Int32Array(H)),
      fixed: [],
      bright: [],
      main: new Uint8Array(H),
      sub: new Uint8Array(H),
      matrices: null,
      spans: [[], []],
      backdrop: new Uint16Array(H),
      cgram: [],
    };
    const scroll = ppu.bg.map((l) => [l.scrollX, l.scrollY]);
    let fixed = ppu.fixedColor,
      bright = ppu.brightness,
      main = ppu.mainScreen,
      sub = ppu.subScreen,
      cg0 = ppu.cgram[0]!;
    const m7: [number, number, number, number] = [
      ppu.mode7.a,
      ppu.mode7.b,
      ppu.mode7.c,
      ppu.mode7.d,
    ];
    const spans = ppu.window.spans.map((s) => ({ ...s }));
    const hdma = ppu.hdma;
    const matrices: [number, number, number, number][] = [];
    let h = 0,
      m7Changed = false;
    for (let y = 0; y < H; y++) {
      for (; h < hdma.length && hdma[h]!.line <= y; h++) {
        const w = hdma[h]!;
        if (w.target === 'scroll') scroll[w.bg] = [w.x, w.y];
        else if (w.target === 'fixedColor') fixed = w.color & 0x7fff;
        else if (w.target === 'brightness') bright = w.value;
        else if (w.target === 'mode7') {
          m7[0] = w.a;
          m7[1] = w.b;
          m7[2] = w.c;
          m7[3] = w.d;
          m7Changed = true;
        } else if (w.target === 'cgram') {
          r.cgram.push({ line: y, index: w.index, color: rgb555(w.color & 0x7fff) });
          if (w.index === 0) cg0 = w.color & 0x7fff;
        } else if (w.target === 'mainScreen') main = w.mask;
        else if (w.target === 'subScreen') sub = w.mask;
        else spans[w.window] = { left: w.left, right: w.right };
      }
      for (let l = 0; l < 4; l++) {
        r.scrollX[l]![y] = scroll[l]![0]!;
        r.scrollY[l]![y] = scroll[l]![1]!;
      }
      r.fixed.push(fixed);
      r.bright.push(bright);
      r.main[y] = main;
      r.sub[y] = sub;
      matrices.push([m7[0], m7[1], m7[2], m7[3]]);
      r.spans[0].push({ ...spans[0]! });
      r.spans[1].push({ ...spans[1]! });
      r.backdrop[y] = cg0;
    }
    if (m7Changed) r.matrices = matrices;
    return r;
  }

  // A BG's 1024 tiles (32 per row) at a tile address and depth.
  private bgTiles(ppu: VirtualSnesPpu, chars: number, bpp: number): Tileset {
    const key = `${chars}:${bpp}`;
    const hit = this.tiles.get(key);
    if (hit && hit.revision === ppu.revisions.vram) return hit.tiles;
    const img = new IndexedImage(256, 256, undefined, { palette: this.palette });
    const vram = ppu.vram,
      px = img.indices,
      words = bpp * 4;
    for (let t = 0; t < 1024; t++) {
      const base = (chars + t * words) & 0x7fff,
        ox = (t & 31) * 8,
        oy = (t >> 5) * 8;
      for (let ty = 0; ty < 8; ty++)
        for (let x = 0; x < 8; x++) {
          const bit = 7 - x;
          let c = 0;
          for (let pair = 0; pair < bpp >> 1; pair++) {
            const w = vram[(base + pair * 8 + ty) & 0x7fff]!;
            c |= ((w >> bit) & 1) << (pair * 2);
            c |= ((w >> (bit + 8)) & 1) << (pair * 2 + 1);
          }
          px[(oy + ty) * 256 + ox + x] = c;
        }
    }
    const tiles = tileset(img, 8);
    this.tiles.set(key, { revision: ppu.revisions.vram, tiles });
    return tiles;
  }

  // A BG's map in 8x8 cells (16x16 tiles as four cells), kept while it is unchanged.
  private bgMap(ppu: VirtualSnesPpu, l: number, bpp: number): TileMap {
    const layer = ppu.bg[l]!,
      big = layer.bigTiles ? 2 : 1;
    const [columns, rowsN] = mapEntries(layer.mapSize);
    const cw = columns * big,
      ch = rowsN * big;
    const tiles = new Uint16Array(cw * ch),
      attrs = new Uint8Array(cw * ch);
    const vram = ppu.vram;
    for (let row = 0; row < rowsN; row++)
      for (let col = 0; col < columns; col++) {
        const e = vram[ppu.mapAddress(l, col, row)]!;
        const flipX = (e & 0x4000) !== 0,
          flipY = (e & 0x8000) !== 0;
        const a = tileAttr({
          palette: bpp === 8 ? 0 : (e >> 10) & 7,
          flipX,
          flipY,
          front: (e & 0x2000) !== 0,
        });
        for (let dy = 0; dy < big; dy++)
          for (let dx = 0; dx < big; dx++) {
            const t =
              (e & 0x3ff) + (big === 2 ? (flipX ? 1 - dx : dx) + 16 * (flipY ? 1 - dy : dy) : 0);
            const i = (row * big + dy) * cw + col * big + dx;
            tiles[i] = (t & 0x3ff) + 1;
            attrs[i] = a;
          }
      }
    const m = this.maps[l];
    if (
      m &&
      m.width === cw &&
      m.height === ch &&
      m.tiles.every((v, i) => v === tiles[i]) &&
      m.attrs.every((v, i) => v === attrs[i])
    )
      return m;
    return (this.maps[l] = tileMap(cw, ch, tiles, attrs));
  }

  // The Mode 7 plane: 256 tiles of 8x8 (pixel bytes) and the 128x128 map (map bytes).
  private mode7Plane(ppu: VirtualSnesPpu): { tiles: Tileset; map: TileMap } {
    if (this.mode7 && this.mode7.revision === ppu.revisions.vram) return this.mode7;
    const vram = ppu.vram;
    const img = new IndexedImage(8, 8 * 256, undefined, { palette: this.palette });
    for (let i = 0; i < 256 * 64; i++) img.indices[i] = vram[i]! >> 8;
    const ids = new Uint16Array(128 * 128);
    for (let i = 0; i < ids.length; i++) ids[i] = (vram[i]! & 0xff) + 1;
    const plane = {
      revision: ppu.revisions.vram,
      tiles: tileset(img, 8),
      map: tileMap(128, 128, ids),
    };
    this.mode7 = plane;
    return plane;
  }
}

export { SnesStageDraw, SnesStageOptions };
