// Turns VirtualSnesPpu state into a `ppu.width` x `ppu.height` RGBA frame (256x224 by
// default), one scanline at a time.
//
// Per line:
// 1. HDMA writes for the line are applied to a working copy of the registers (and of the
//    CGRAM entries they touch); the PPU itself is never changed.
// 2. Each enabled background layer and the sprites are drawn into line buffers of
//    CGRAM indices (0 = transparent) with a depth taken from the mode's priority order.
// 3. Main screen and (when color math uses it) sub screen keep the front-most pixel;
//    the backdrop is CGRAM 0 on the main screen and the fixed color on the sub screen.
// 4. Color math, then master brightness, then BGR555 → RGBA.
//
// Priority order, front to back (H/L = tile priority bit set/clear, OBJn = sprite priority):
//   mode 0  OBJ3 BG1H BG2H OBJ2 BG1L BG2L OBJ1 BG3H BG4H OBJ0 BG3L BG4L
//   mode 1  OBJ3 BG1H BG2H OBJ2 BG1L BG2L OBJ1 BG3H OBJ0 BG3L   (BG3H first with bg3Priority)
//   mode 2, 3, 4  OBJ3 BG1H OBJ2 BG2H OBJ1 BG1L OBJ0 BG2L
//                 (modes 2 and 4 scroll BG1 / BG2 per 8-pixel column from BG3's map)
//   mode 7  OBJ3 OBJ2 OBJ1 BG1 OBJ0
// Sprites: evaluated from ppu.obj.firstSprite (default 0) through all 128; earlier ones win
// where they overlap, then the winner sits at its own priority. At most 32 sprites and 34
// 8-pixel slivers per line when `spriteLimit` is true (the rest are counted in
// droppedSprites); false lifts the limits; a number n allows n sprites and
// ceil(n * 34 / 32) slivers per line, e.g. more for a wide picture. spriteDropOrder picks
// which slivers go; spriteFlags reports the hardware's range / time over per line.
// Windows: per line, each pixel gets a bit per layer (BG1..BG4, OBJ, color window) that
// says whether the layer's window combination covers it. Layers in window.main / sub are
// not drawn there on that screen; the color window clips the main color to black and/or
// turns math off as window.clip / prevent say.
// Mode 7's flipX and flipY mirror the whole picture (255 - x / 255 - y at 256x224 is the
// hardware's; on a taller picture flipY uses height - 1 - y).
//
// The steps live in their own modules: SnesLineRegs (priority tables, HDMA), SnesBgLine
// (backgrounds), SnesSpriteLine (sprites and the per-line limits) and SnesColorMath
// (windows, color math and output).
import { VirtualSnesPpu, SNES_WIDTH, SNES_MAX_WIDTH } from './VirtualSnesPpu.js';
import {
  depthTable,
  cachedDepth,
  LAYER_BPP,
  layerBpp,
  lineRegs,
  applyHdma,
} from './SnesLineRegs.js';
import { newBgLineBuffers, drawBgLine } from './SnesBgLine.js';
import {
  SnesSpriteLimit,
  snesLineLimits,
  SnesSpriteDropOrder,
  SnesSpriteLine,
  newSnesSpriteLine,
  snesSpriteLine,
  SnesSpriteFlags,
  newSnesSpriteFlags,
  resetSnesSpriteFlags,
  setSnesSpriteFlags,
} from './SnesSpriteLine.js';
import {
  OBJ,
  BACK,
  windowLine,
  ComposedLine,
  directColor,
  emitMathLine,
  emitSolidLine,
} from './SnesColorMath.js';

type SnesRenderOptions = {
  spriteLimit?: SnesSpriteLimit;
  // Which slivers a line over its sliver limit loses (default 'rosie', see SnesSpriteLine).
  spriteDropOrder?: SnesSpriteDropOrder;
  // Layer bits (LAYER) to leave out, for debug views.
  hideLayers?: number;
  // Receives the final BGR555 color of every pixel, for tests and hashing.
  colors?: Uint16Array;
};

class SnesRenderer {
  // Line buffers, sized for the widest picture; a frame uses the first `w` entries.
  // Per layer: CGRAM index (0 = transparent) and the tile priority bit.
  private readonly bg = newBgLineBuffers();
  private readonly obj = newSnesSpriteLine();
  private readonly mainDepth = new Int8Array(SNES_MAX_WIDTH);
  private readonly subDepth = new Int8Array(SNES_MAX_WIDTH);
  private readonly line: ComposedLine = {
    mainColor: new Uint8Array(SNES_MAX_WIDTH),
    mainSource: new Uint8Array(SNES_MAX_WIDTH),
    subColor: new Uint8Array(SNES_MAX_WIDTH),
    // Per pixel of the line: bit n = layer n (BG1..BG4, OBJ, color) is inside its window.
    win: new Uint8Array(SNES_MAX_WIDTH),
    mainDirect: new Uint16Array(SNES_MAX_WIDTH),
    subDirect: new Uint16Array(SNES_MAX_WIDTH),
  };
  private readonly subSource = new Uint8Array(SNES_MAX_WIDTH);
  private readonly cgram = new Uint16Array(256);
  // Width of the frame being rendered.
  private w = SNES_WIDTH;
  // Sprites (or slivers) dropped by the per-line limits in the last frame.
  droppedSprites = 0;
  // The hardware's range over / time over flags for the last frame, per line and for the
  // whole frame, on every line out of force blank (as the hardware evaluates sprites
  // whether or not they are shown). A renderer output
  // (as on the console, STAT77), not game state.
  readonly spriteFlags: SnesSpriteFlags = newSnesSpriteFlags();

  render(ppu: VirtualSnesPpu, out: Uint8ClampedArray, options: SnesRenderOptions = {}): void {
    const width = ppu.width,
      height = ppu.height;
    this.w = width;
    if (out.length < width * height * 4) throw new RangeError('output too small');
    const limits = snesLineLimits(options.spriteLimit ?? true);
    const hide = options.hideLayers ?? 0;
    const order = options.spriteDropOrder ?? 'rosie';
    this.droppedSprites = 0;
    resetSnesSpriteFlags(this.spriteFlags, height);
    const cgram = this.cgram;
    cgram.set(ppu.cgram);
    const regs = lineRegs(ppu);
    const words =
      out.byteOffset % 4 === 0
        ? new Uint32Array(out.buffer, out.byteOffset, width * height)
        : undefined;
    const math = ppu.colorMath;
    const mosaic = Math.max(1, Math.min(16, Math.trunc(ppu.mosaicSize)));
    const winRegs = ppu.window;
    const windowsUsed = winRegs.layers.some((l) => l.w1 || l.w2);
    const line = this.line;

    for (let y = 0; y < height; y++) {
      applyHdma(ppu, y, regs, cgram);
      const row = y * width;
      if (ppu.forceBlank) {
        emitSolidLine(out, words, row, width, 0, options.colors);
        continue;
      }
      // Sprites are evaluated on every line out of force blank, shown or not (the flags).
      const dropped = snesSpriteLine(ppu, y, limits, width, this.obj, order);
      setSnesSpriteFlags(this.spriteFlags, y, this.obj.flags);
      if (regs.bright === 0) {
        emitSolidLine(out, words, row, width, 0, options.colors);
        continue;
      }
      const { main, sub } = regs;
      const shown = (main | sub) & ~hide;
      const useSub = math.subScreen && math.layers !== 0;
      const depth = cachedDepth(regs.mode, regs.bg3Priority, ppu.extBg);
      const bpp = layerBpp(regs.mode, ppu.extBg);
      drawBgLine(ppu, y, shown, bpp, mosaic, regs, width, this.bg);
      // Direct color applies to BG1 when it has 8bpp tiles (mode 3, Mode 7).
      const direct = ppu.directColor && bpp[0] === 8;
      const objShown = (shown & 16) !== 0;
      if (objShown) this.droppedSprites += dropped;
      if (windowsUsed) windowLine(winRegs, regs.spans, width, line.win);
      else line.win.fill(0);

      this.compose(
        line.mainColor,
        this.mainDepth,
        line.mainSource,
        main & ~hide,
        depth,
        bpp,
        objShown,
        winRegs.main,
      );
      if (useSub)
        this.compose(
          line.subColor,
          this.subDepth,
          direct ? this.subSource : null,
          sub & ~hide,
          depth,
          bpp,
          objShown,
          winRegs.sub,
        );
      if (direct) this.directLine(regs.mode === 7, useSub);
      const m = {
        cgram,
        direct,
        fixed: regs.fixed,
        bright: regs.bright,
        useSub,
        math,
        clip: winRegs.clip,
        prevent: winRegs.prevent,
      };
      emitMathLine(out, words, row, width, line, m, options.colors);
    }
  }

  // Fills mainDirect / subDirect where the pixel comes from BG1, for direct color.
  private directLine(mode7: boolean, useSub: boolean) {
    const line = this.line,
      ix = this.bg.index[0]!,
      pal = this.bg.pal;
    for (let x = 0; x < this.w; x++) {
      line.mainDirect[x] =
        line.mainSource[x] === 0 ? 0x8000 | directColor(ix[x]!, mode7 ? 0 : pal[x]!) : 0;
      if (useSub)
        line.subDirect[x] =
          this.subSource[x] === 0 && line.subColor[x]
            ? 0x8000 | directColor(ix[x]!, mode7 ? 0 : pal[x]!)
            : 0;
    }
  }

  // Keeps the front-most pixel of the layers in `mask` (color 0 = backdrop). Layers in
  // `windowed` are left out where their window covers the pixel.
  private compose(
    color: Uint8Array,
    dep: Int8Array,
    source: Uint8Array | null,
    mask: number,
    depth: Int8Array,
    bpp: readonly number[],
    objShown: boolean,
    windowed: number,
  ) {
    const win = this.line.win;
    color.fill(0);
    dep.fill(0);
    if (source) source.fill(BACK);
    for (let l = 0; l < 4; l++) {
      if (!bpp[l] || !(mask & (1 << l))) continue;
      const ix = this.bg.index[l]!,
        pr = this.bg.prio[l]!;
      const d0 = depth[l * 2]!,
        d1 = depth[l * 2 + 1]!;
      const cut = windowed & (1 << l);
      for (let x = 0; x < this.w; x++) {
        const c = ix[x]!;
        if (!c || win[x]! & cut) continue;
        const d = pr[x] ? d1 : d0;
        if (d > dep[x]!) {
          dep[x] = d;
          color[x] = c;
          if (source) source[x] = l;
        }
      }
    }
    if (objShown && mask & 16) {
      const ix = this.obj.index,
        pr = this.obj.prio;
      const cut = windowed & 16;
      for (let x = 0; x < this.w; x++) {
        const c = ix[x]!;
        if (!c || win[x]! & cut) continue;
        const d = depth[8 + pr[x]!]!;
        if (d > dep[x]!) {
          dep[x] = d;
          color[x] = c;
          // Only sprite palettes 4-7 (CGRAM 192-255) take part in color math.
          if (source) source[x] = c >= 192 ? OBJ : OBJ + 2;
        }
      }
    }
  }
}

export {
  SnesRenderer,
  SnesRenderOptions,
  SnesSpriteLimit,
  snesLineLimits,
  depthTable as snesDepthTable,
  LAYER_BPP as SNES_LAYER_BPP,
  SnesSpriteDropOrder,
  SnesSpriteFlags,
  SnesSpriteLine,
  newSnesSpriteLine,
  snesSpriteLine,
};
