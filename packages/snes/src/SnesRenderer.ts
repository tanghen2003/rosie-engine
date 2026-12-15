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
  LineRegs,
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
  emitHiresLine,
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

// Line buffers hold up to 2 * SNES_MAX_WIDTH half-pixels (hi-res modes).
const LINE_MAX = SNES_MAX_WIDTH * 2;

// What every line of one frame shares.
type FrameState = {
  ppu: VirtualSnesPpu;
  out: Uint8ClampedArray;
  words: Uint32Array | undefined;
  colors: Uint16Array | undefined;
  // Output pixels per line (2 * width on a hires PPU).
  outW: number;
  regs: LineRegs;
  limits: { sprites: number; slivers: number };
  hide: number;
  order: SnesSpriteDropOrder;
  mosaic: number;
  windowsUsed: boolean;
};

class SnesRenderer {
  // Line buffers, sized for the widest picture; a frame uses the first `w` entries.
  // Per layer: CGRAM index (0 = transparent) and the tile priority bit.
  private readonly bg = newBgLineBuffers(LINE_MAX);
  private readonly obj = newSnesSpriteLine();
  private readonly mainDepth = new Int8Array(LINE_MAX);
  private readonly subDepth = new Int8Array(LINE_MAX);
  private readonly line: ComposedLine = {
    mainColor: new Uint8Array(LINE_MAX),
    mainSource: new Uint8Array(LINE_MAX),
    subColor: new Uint8Array(LINE_MAX),
    // Per pixel of the line: bit n = layer n (BG1..BG4, OBJ, color) is inside its window.
    win: new Uint8Array(LINE_MAX),
    mainDirect: new Uint16Array(LINE_MAX),
    subDirect: new Uint16Array(LINE_MAX),
  };
  private readonly subSource = new Uint8Array(LINE_MAX);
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
    const outW = ppu.hires ? width * 2 : width,
      outH = ppu.interlace ? height * 2 : height;
    if (out.length < outW * outH * 4) throw new RangeError('output too small');
    this.droppedSprites = 0;
    resetSnesSpriteFlags(this.spriteFlags, height);
    this.cgram.set(ppu.cgram);
    const winRegs = ppu.window;
    const f: FrameState = {
      ppu,
      out,
      words:
        out.byteOffset % 4 === 0
          ? new Uint32Array(out.buffer, out.byteOffset, outW * outH)
          : undefined,
      colors: options.colors,
      outW,
      regs: lineRegs(ppu),
      limits: snesLineLimits(options.spriteLimit ?? true),
      hide: options.hideLayers ?? 0,
      order: options.spriteDropOrder ?? 'rosie',
      mosaic: Math.max(1, Math.min(16, Math.trunc(ppu.mosaicSize))),
      windowsUsed: winRegs.layers.some((l) => l.w1 || l.w2),
    };
    for (let y = 0; y < height; y++) {
      applyHdma(ppu, y, f.regs, this.cgram);
      const row = (ppu.interlace ? y * 2 : y) * outW;
      if (ppu.forceBlank) emitSolidLine(out, f.words, row, outW, 0, f.colors);
      else {
        // Sprites are evaluated on every line out of force blank, shown or not (the flags).
        const dropped = snesSpriteLine(ppu, y, f.limits, ppu.width, this.obj, f.order);
        setSnesSpriteFlags(this.spriteFlags, y, this.obj.flags);
        if (f.regs.bright === 0) emitSolidLine(out, f.words, row, outW, 0, f.colors);
        else this.drawLine(f, y, 0, row, dropped);
      }
      if (!ppu.interlace) continue;
      // Interlace: field 1 is drawn when it differs, else line 2y is copied.
      const hiMode = f.regs.mode === 5 || f.regs.mode === 6;
      if (!ppu.forceBlank && f.regs.bright && ((ppu.bgInterlace && hiMode) || ppu.objInterlace))
        this.drawLine(f, y, 1, row + outW, 0);
      else {
        out.copyWithin((row + outW) * 4, row * 4, (row + outW) * 4);
        f.colors?.copyWithin(row + outW, row, row + outW);
      }
    }
  }

  // One visible line of field `field` (output row `row`): backgrounds, sprites, windows,
  // both screens, then output. Field 0's sprites are already evaluated into this.obj
  // (`dropped` of them cut); field 1 evaluates its own rows, and counts and flags come
  // from field 0.
  private drawLine(f: FrameState, y: number, field: number, row: number, dropped: number): void {
    const { ppu, regs, hide } = f;
    const width = ppu.width,
      math = ppu.colorMath,
      winRegs = ppu.window,
      line = this.line;
    const { main, sub } = regs;
    const shown = (main | sub) & ~hide;
    // Hi-res modes compose at 2 * width (BG in half-pixels; sprites, windows in pixels).
    const hiMode = regs.mode === 5 || regs.mode === 6;
    this.w = hiMode ? width * 2 : width;
    const interleave = ppu.hires && (hiMode || ppu.pseudoHires);
    const useSub = math.subScreen && math.layers !== 0;
    const depth = cachedDepth(regs.mode, regs.bg3Priority, ppu.extBg);
    const bpp = layerBpp(regs.mode, ppu.extBg);
    // Modes 5 / 6 with screen interlace read BG line 2y + field.
    const bgY = hiMode && ppu.interlace && ppu.bgInterlace ? y * 2 + field : y;
    drawBgLine(ppu, bgY, shown, bpp, f.mosaic, regs, width, this.bg);
    // Direct color applies to BG1 when it has 8bpp tiles (mode 3, Mode 7).
    const direct = ppu.directColor && bpp[0] === 8;
    const objShown = (shown & 16) !== 0;
    if (field) snesSpriteLine(ppu, y, f.limits, width, this.obj, f.order, field);
    else if (objShown) this.droppedSprites += dropped;
    if (f.windowsUsed) windowLine(winRegs, regs.spans, width, line.win);
    else line.win.fill(0);
    const s = hiMode ? 1 : 0;
    const mainMask = main & ~hide;
    this.compose(
      line.mainColor,
      this.mainDepth,
      line.mainSource,
      mainMask,
      depth,
      bpp,
      objShown,
      winRegs.main,
      s,
    );
    if (useSub || interleave)
      this.compose(
        line.subColor,
        this.subDepth,
        direct ? this.subSource : null,
        sub & ~hide,
        depth,
        bpp,
        objShown,
        winRegs.sub,
        s,
      );
    if (direct) this.directLine(regs.mode === 7, useSub || interleave);
    const m = {
      cgram: this.cgram,
      direct,
      fixed: regs.fixed,
      bright: regs.bright,
      useSub,
      math,
      clip: winRegs.clip,
      prevent: winRegs.prevent,
    };
    if (!ppu.hires && !hiMode) {
      emitMathLine(f.out, f.words, row, width, line, m, f.colors);
      return;
    }
    // The color window in half-pixels for a line composed at 2 * width.
    if (hiMode) for (let x = width * 2 - 1; x >= 0; x--) line.win[x] = line.win[x >> 1]!;
    const kind = !ppu.hires ? 'odd' : hiMode ? 'hires' : interleave ? 'interleave' : 'double';
    emitHiresLine(f.out, f.words, row, width, line, m, f.colors, kind);
  }

  // Fills mainDirect / subDirect where the pixel comes from BG1, for direct color (the sub
  // screen when it is used for math or shown in half-pixels).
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
    s = 0,
  ) {
    const win = this.line.win,
      w = this.w;
    color.fill(0, 0, w);
    dep.fill(0, 0, w);
    if (source) source.fill(BACK, 0, w);
    for (let l = 0; l < 4; l++) {
      if (!bpp[l] || !(mask & (1 << l))) continue;
      const ix = this.bg.index[l]!,
        pr = this.bg.prio[l]!;
      const d0 = depth[l * 2]!,
        d1 = depth[l * 2 + 1]!;
      const cut = windowed & (1 << l);
      for (let x = 0; x < w; x++) {
        const c = ix[x]!;
        if (!c || (cut && win[x >> s]! & cut)) continue;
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
      // Sprites are in pixels: on a line composed in half-pixels each covers two.
      for (let x = 0; x < w; x++) {
        const c = ix[x >> s]!;
        if (!c || (cut && win[x >> s]! & cut)) continue;
        const d = depth[8 + pr[x >> s]!]!;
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
