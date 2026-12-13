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
// Known difference: with mosaic, a change by HDMA of a mosaic layer's scroll or Mode 7
// matrix inside a mosaic block (or a main / sub change there) can show different rows.
//
// The Stage must be the PPU's size. drawTo sets the Stage's view to (0, 0), its clip to
// the whole picture, its window spans and its composite settings; commands go at layers
// base .. base + 12 (base 0 by default).
import { Stage, IndexedImage, Palette, WindowUse, paletteLines } from '@rosie-engine/render2d';
import { VirtualSnesPpu, LayerWindow } from './VirtualSnesPpu.js';
import { s13, clip10 } from './SnesBgLine.js';
import { Rows, stageRows, rgb555 } from './SnesStageRows.js';
import { SnesStageTiles } from './SnesStageTiles.js';
import {
  SnesRenderOptions,
  snesDepthTable,
  SNES_LAYER_BPP,
  snesLineLimits,
  snesSpriteLine,
  newSnesSpriteLine,
} from './SnesRenderer.js';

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
  base: number;
  hide: number;
  useSub: boolean;
};

class SnesStageDraw {
  // Sprites and slivers dropped by the per-line limits in the last drawTo.
  droppedSprites = 0;
  private readonly palette = new Palette(new Array<number>(256).fill(0));
  private readonly vramTiles = new SnesStageTiles(this.palette);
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
    const rows = stageRows(ppu);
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
      const tiles = this.vramTiles.bgTiles(ppu, layer.chars, bpp[l]!),
        map = this.vramTiles.bgMap(ppu, l, bpp[l]!);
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
    const plane = this.vramTiles.mode7Plane(ppu);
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
}

export { SnesStageDraw, SnesStageOptions };
