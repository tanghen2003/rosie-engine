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
// Tiles are decoded again when the VRAM revision changes, maps when their cells change
// (SnesStageTiles); HDMA becomes per-row values in SnesStageRows.
// Direct color on mode 3 draws BG1 as one map per palette-bit value (each with its own
// palette), and HDMA 'mode' / 'bgRegs' switches draw each run of rows with its own maps: a
// frame may then use more than four maps, which STYLE_SNES_STRICT's backgroundLayers
// reports although the console has four layers.
// A hi-res or interlace PPU, or a frame with a row in mode 5 / 6, is drawn as the
// reference renderer's frame, one true-color image: the Stage cannot interleave main and
// sub screen half-pixels.
// Modes 2 and 4 (offset-per-tile) draw BG1 / BG2 as per-line planes (SnesStageOpt) with the
// renderer's own line function, since a tilemap scrolls per row, not per 8-pixel column.
// Known difference: with mosaic, a change by HDMA of a mosaic layer's scroll or Mode 7
// matrix inside a mosaic block (or a main / sub change there) can show different rows.
//
// The Stage must be the PPU's size. drawTo sets the Stage's view to (0, 0), its clip to
// the whole picture, its window spans and its composite settings; commands go at layers
// base .. base + 12 (base 0 by default).
import {
  Stage,
  IndexedImage,
  Image2d,
  Palette,
  WindowUse,
  paletteLines,
} from '@rosie-engine/render2d';
import { VirtualSnesPpu, LayerWindow } from './VirtualSnesPpu.js';
import { s13, clip10 } from './SnesBgLine.js';
import { Rows, RowSegment, stageRows, rgb555 } from './SnesStageRows.js';
import { cachedDepth, layerBpp } from './SnesLineRegs.js';
import { directColor } from './SnesColorMath.js';
import { SnesStageTiles } from './SnesStageTiles.js';
import { OptPlane, SnesStageOpt } from './SnesStageOpt.js';
import {
  SnesRenderer,
  SnesRenderOptions,
  snesLineLimits,
  snesSpriteLine,
  newSnesSpriteLine,
} from './SnesRenderer.js';
import { newSnesSpriteFlags, resetSnesSpriteFlags, setSnesSpriteFlags } from './SnesSpriteLine.js';

type SnesStageOptions = Omit<SnesRenderOptions, 'colors'> & { layer?: number };

function windowUse(w: LayerWindow): WindowUse | undefined {
  if (!w.w1 && !w.w2) return undefined;
  return {
    w1: w.w1 ? (w.w1Invert ? 'outside' : 'inside') : undefined,
    w2: w.w2 ? (w.w2Invert ? 'outside' : 'inside') : undefined,
    logic: w.logic,
  };
}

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
  // The rows being drawn (one HDMA mode segment) and its registers.
  seg: RowSegment;
  base: number;
  hide: number;
  useSub: boolean;
  // Offset-per-tile planes, filled at the first mode 2 / 4 run of the frame.
  opt?: OptPlane[];
};

// Whether any row is in mode 5 or 6: the PPU's mode or an HDMA 'mode' write.
function usesHiResMode(ppu: VirtualSnesPpu): boolean {
  if (ppu.mode === 5 || ppu.mode === 6) return true;
  return ppu.hdma.some((w) => w.target === 'mode' && (w.mode === 5 || w.mode === 6));
}

class SnesStageDraw {
  // Sprites and slivers dropped by the per-line limits in the last drawTo.
  droppedSprites = 0;
  // The hardware's range over / time over flags for the last draw (as SnesRenderer's).
  readonly spriteFlags = newSnesSpriteFlags();
  private readonly palette = new Palette(new Array<number>(256).fill(0));
  private readonly vramTiles = new SnesStageTiles(this.palette);
  private planes: IndexedImage[] = [];
  private readonly line = newSnesSpriteLine();
  private readonly direct: (Palette | undefined)[] = [];
  private readonly optPlanes = new SnesStageOpt();
  private hiresRenderer: SnesRenderer | null = null;
  private hiresImage: Image2d | null = null;

  draw(ppu: VirtualSnesPpu, stage: Stage, o: SnesStageOptions = {}): void {
    if (ppu.hires || ppu.interlace || usesHiResMode(ppu)) {
      this.rendererFrame(ppu, stage, o);
      return;
    }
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
    const rows = stageRows(ppu);
    const math = ppu.colorMath;
    const d: DrawState = {
      ppu,
      stage,
      rows,
      lines: rows.cgram.length ? paletteLines(rows.cgram) : undefined,
      depth: cachedDepth(ppu.mode, ppu.bg3Priority, ppu.extBg),
      seg: rows.segments[0]!,
      base: o.layer ?? 0,
      hide: o.hideLayers ?? 0,
      useSub: math.subScreen && math.layers !== 0,
    };
    this.composite(d);
    this.backdrop(d);
    const used = this.spritePlanes(d, o);
    // Backgrounds and sprites per run of rows with one BG mode (one run without HDMA
    // 'mode' / 'bgRegs' writes).
    for (const seg of rows.segments) {
      d.seg = seg;
      d.depth = cachedDepth(seg.mode, seg.bg3Priority, ppu.extBg);
      this.backgrounds(d);
      this.sprites(d, used);
    }
  }

  // A hi-res or interlace PPU, or rows in modes 5 / 6 (which compose in half-pixels, even
  // on a normal-width picture): the reference renderer's frame as one true-color image, as
  // the Stage's composite works in whole pixels and whole rows.
  private rendererFrame(ppu: VirtualSnesPpu, stage: Stage, o: SnesStageOptions): void {
    const W = ppu.hires ? ppu.width * 2 : ppu.width,
      H = ppu.interlace ? ppu.height * 2 : ppu.height;
    if (stage.width !== W || stage.height !== H)
      throw new RangeError(`the Stage is ${stage.width}x${stage.height}, the PPU ${W}x${H}`);
    stage.view();
    stage.clip();
    stage.composite({ math: null, brightness: 15 });
    const r = (this.hiresRenderer ??= new SnesRenderer());
    if (this.hiresImage?.width !== W || this.hiresImage.height !== H)
      this.hiresImage = new Image2d(W, H);
    const img = this.hiresImage;
    const bytes = new Uint8ClampedArray(img.pixels.buffer, img.pixels.byteOffset, W * H * 4);
    r.render(ppu, bytes, o);
    this.droppedSprites = r.droppedSprites;
    resetSnesSpriteFlags(this.spriteFlags, ppu.height);
    this.spriteFlags.lines.set(r.spriteFlags.lines);
    this.spriteFlags.rangeOver = r.spriteFlags.rangeOver;
    this.spriteFlags.timeOver = r.spriteFlags.timeOver;
    stage.image(img.frame(), 0, 0, { layer: o.layer ?? 0, live: true, sprite: false });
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

  // Draws `add` once per run of rows (inside d.seg) where the layer is on the same screens,
  // with each screen's window.
  private perScreens(d: DrawState, bit: number, add: (o: object) => void): void {
    const { ppu, stage, rows, hide, useSub } = d;
    const W = ppu.width,
      win = ppu.window,
      math = ppu.colorMath;
    const use = windowUse(win.layers[31 - Math.clz32(bit)]!);
    const mainWin = win.main & bit ? use : undefined,
      subWin = win.sub & bit ? use : undefined;
    const on = (y: number) =>
      hide & bit ? 0 : (rows.main[y]! & bit ? 1 : 0) | (useSub && rows.sub[y]! & bit ? 2 : 0);
    const end = d.seg.y1;
    for (let y0 = d.seg.y0; y0 < end;) {
      const s = on(y0);
      let y1 = y0 + 1;
      while (y1 < end && on(y1) === s) y1++;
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
    const { ppu, stage, rows, depth, seg } = d;
    const bpp = layerBpp(seg.mode, ppu.extBg);
    // Direct color: BG1's 8bpp tiles take their colors from the pixel and palette bits.
    const direct = ppu.directColor && bpp[0] === 8;
    if (seg.mode === 2 || seg.mode === 4) {
      this.optLayers(d);
      return;
    }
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
      if (seg.mode === 7) {
        if (direct && l === 0) common.palette = this.directPalette(0);
        if (direct && l === 0) common.paletteLines = undefined;
        this.mode7Layer(d, common, l);
        continue;
      }
      const tiles = this.vramTiles.bgTiles(ppu, seg.bg[l]!.chars, bpp[l]!);
      const front = depth[l * 2 + 1]!;
      // One map, or with direct color one per palette-bit value (each its own palette).
      for (const part of direct && l === 0 ? [0, 1, 2, 3, 4, 5, 6, 7] : [-1]) {
        const map = this.vramTiles.bgMap(ppu, l, bpp[l]!, seg.bg[l]!.tilemap, part);
        if (!map) continue;
        const palette = part >= 0 ? this.directPalette(part) : common.palette;
        this.perScreens(d, 1 << l, (s) =>
          stage.tilemap(tiles, map, {
            ...common,
            ...s,
            palette,
            paletteLines: part >= 0 ? undefined : common.paletteLines,
            paletteSize: bpp[l] === 2 ? 4 : bpp[l] === 4 ? 16 : 256,
            paletteOffset: seg.mode === 0 ? l * 32 : 0,
            frontLayer: d.base + front,
            lineScrollX: rows.scrollX[l],
            lineScrollY: rows.scrollY[l],
          }),
        );
      }
    }
  }

  // Modes 2 and 4: BG1 / BG2 as per-line planes (SnesStageOpt), at their depths.
  private optLayers(d: DrawState): void {
    d.opt ??= this.optPlanes.fill(d.ppu, this.palette);
    for (const p of d.opt)
      this.perScreens(d, 1 << p.layer, (s) =>
        d.stage.image(p.image.frame(), 0, 0, {
          ...s,
          layer: d.base + d.depth[p.layer * 2 + p.prio]!,
          palette: p.part >= 0 ? this.directPalette(p.part) : this.palette,
          paletteLines: p.part >= 0 ? undefined : d.lines,
          live: true,
          sprite: false,
        }),
      );
  }

  // Mode 7: an affine tilemap of the 128x128 plane, the registers as its matrix. BG2
  // (EXTBG, l = 1) is the same plane twice: pixels with bit 7 clear at BG2's low depth,
  // those with it set at its high depth.
  private mode7Layer(d: DrawState, common: LayerCommon, l: number): void {
    for (const ext of l === 0 ? ([0] as const) : ([1, 2] as const)) {
      const layer = l === 0 ? common.layer : d.base + d.depth[2 + ext - 1]!;
      this.mode7Plane(d, { ...common, layer }, l, ext);
    }
  }

  private mode7Plane(d: DrawState, common: LayerCommon, l: number, ext: 0 | 1 | 2): void {
    const { ppu, stage, rows } = d;
    const m = ppu.mode7,
      cx = s13(m.centerX),
      cy = s13(m.centerY);
    const plane = this.vramTiles.mode7Plane(ppu, ext);
    this.perScreens(d, 1 << l, (s) =>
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
  private sprites(d: DrawState, used: boolean[]): void {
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

  // The 256 direct colors for palette bits `p`, made once.
  private directPalette(p: number): Palette {
    let pal = this.direct[p];
    if (!pal) {
      const colors = new Array<number>(256);
      for (let v = 0; v < 256; v++) colors[v] = rgb555(directColor(v, p));
      pal = this.direct[p] = new Palette(colors);
    }
    return pal;
  }

  // Picks the sprites line by line into the eight planes (priority x palettes 0-3 / 4-7).
  // Gives which planes have any pixel.
  private spritePlanes(d: DrawState, o: SnesStageOptions): boolean[] {
    const { ppu, rows, hide } = d;
    const W = ppu.width,
      H = ppu.height;
    this.droppedSprites = 0;
    resetSnesSpriteFlags(this.spriteFlags, H);
    const limits = snesLineLimits(o.spriteLimit ?? true);
    if (this.planes.length === 0 || this.planes[0]!.width !== W || this.planes[0]!.height !== H)
      this.planes = Array.from(
        { length: 8 },
        () => new IndexedImage(W, H, undefined, { palette: this.palette }),
      );
    const used = new Array<boolean>(8).fill(false);
    for (const p of this.planes) p.indices.fill(0);
    const sp = this.line;
    // As SnesRenderer: sprites are evaluated on every line out of force blank, shown or
    // not (the flags); drawn and counted only where shown at a brightness above 0.
    for (let y = 0; y < H && !ppu.forceBlank; y++) {
      const on = rows.main[y]! | rows.sub[y]!;
      const dropped = snesSpriteLine(ppu, y, limits, W, sp, o.spriteDropOrder);
      setSnesSpriteFlags(this.spriteFlags, y, sp.flags);
      if (!(on & 16) || on & hide & 16 || rows.bright[y] === 0) continue;
      this.droppedSprites += dropped;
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
}

export { SnesStageDraw, SnesStageOptions };
