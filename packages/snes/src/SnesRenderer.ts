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
//   mode 3  OBJ3 BG1H OBJ2 BG2H OBJ1 BG1L OBJ0 BG2L
//   mode 7  OBJ3 OBJ2 OBJ1 BG1 OBJ0
// Sprites: lower OAM index wins over higher where they overlap, then the winner sits at
// its own priority. At most 32 sprites and 34 8-pixel slivers per line when
// `spriteLimit` is true (the rest are counted in droppedSprites); false lifts the limits; a
// number n allows n sprites and ceil(n * 34 / 32) slivers per line, e.g. more for a wide
// picture.
// Windows: per line, each pixel gets a bit per layer (BG1..BG4, OBJ, color window) that
// says whether the layer's window combination covers it. Layers in window.main / sub are
// not drawn there on that screen; the color window clips the main color to black and/or
// turns math off as window.clip / prevent say.
// Mode 7's flipX and flipY mirror the whole picture (255 - x / 255 - y at 256x224 is the
// hardware's; on a taller picture flipY uses height - 1 - y).
import {
  VirtualSnesPpu,
  WindowRegs,
  WindowSpan,
  ColorWindowMode,
  SNES_WIDTH,
  SNES_MAX_WIDTH,
  mapEntries,
  Mode7Regs,
  BgMode,
} from './VirtualSnesPpu.js';
import { expand5 } from './SnesColor.js';

// true: 32 sprites and 34 slivers per line, as on hardware. false: no limit. A number n:
// n sprites (1..128) and ceil(n * 34 / 32) slivers per line.
type SnesSpriteLimit = boolean | number;
function snesLineLimits(limit: SnesSpriteLimit): { sprites: number; slivers: number } {
  if (limit === true) return { sprites: 32, slivers: 34 };
  if (limit === false) return { sprites: 128, slivers: Infinity };
  if (!Number.isInteger(limit) || limit < 1 || limit > 128)
    throw new RangeError(`sprite limit ${limit}: must be true, false or 1..128`);
  return { sprites: limit, slivers: Math.ceil((limit * 34) / 32) };
}

type SnesRenderOptions = {
  spriteLimit?: SnesSpriteLimit;
  // Layer bits (LAYER) to leave out, for debug views.
  hideLayers?: number;
  // Receives the final BGR555 color of every pixel, for tests and hashing.
  colors?: Uint16Array;
};

// Depth per (layer, priority): higher is in front. Index: BG n (0..3) * 2 + priority bit,
// sprites at 8 + priority (0..3). 0 = not shown in this mode.
function depthTable(mode: BgMode, bg3Priority: boolean): Int8Array {
  const order: string[] =
    mode === 0
      ? ['O3', '0H', '1H', 'O2', '0L', '1L', 'O1', '2H', '3H', 'O0', '2L', '3L']
      : mode === 1
        ? bg3Priority
          ? ['2H', 'O3', '0H', '1H', 'O2', '0L', '1L', 'O1', 'O0', '2L']
          : ['O3', '0H', '1H', 'O2', '0L', '1L', 'O1', '2H', 'O0', '2L']
        : mode === 3
          ? ['O3', '0H', 'O2', '1H', 'O1', '0L', 'O0', '1L']
          : ['O3', 'O2', 'O1', '0L', 'O0'];
  const t = new Int8Array(12);
  order.forEach((k, i) => {
    const depth = order.length - i;
    if (k[0] === 'O') t[8 + Number(k[1])] = depth;
    else t[Number(k[0]) * 2 + (k[1] === 'H' ? 1 : 0)] = depth;
    // Mode 7 has no tile priority: both slots of BG1 share the depth.
    if (k === '0L' && mode === 7) t[1] = depth;
  });
  return t;
}

// Bits per pixel of each BG in a mode (0 = layer absent).
const LAYER_BPP: Record<BgMode, readonly number[]> = {
  0: [2, 2, 2, 2],
  1: [4, 4, 2, 0],
  3: [8, 4, 0, 0],
  7: [8, 0, 0, 0],
};

// Whether `mode` applies to a pixel inside (or outside) the color window.
const inColorMode = (mode: ColorWindowMode, inside: boolean) =>
  mode === 'always' || (mode === 'inside' ? inside : mode === 'outside' ? !inside : false);

const LITTLE_ENDIAN = new Uint8Array(Uint32Array.of(1).buffer)[0] === 1;
const OBJ = 4,
  BACK = 5;

// Mode 7 coordinates are 13-bit signed; the scroll minus center term is 10-bit signed.
const s13 = (v: number) => ((v & 0x1fff) ^ 0x1000) - 0x1000;
const clip10 = (v: number) => (v & 0x2000 ? v | ~0x3ff : v & 0x3ff);

// Sprites on line y into out.index / prio (CGRAM index 128..255 or 0, priority 0..3);
// lower OAM index wins. Returns the sprites and slivers dropped by `limits`. Shared with
// the render2d translation.
type SnesSpriteLine = {
  index: Uint8Array;
  prio: Uint8Array;
  owner: Int16Array;
  list: Int16Array;
};
const newSnesSpriteLine = (): SnesSpriteLine => ({
  index: new Uint8Array(SNES_MAX_WIDTH),
  prio: new Uint8Array(SNES_MAX_WIDTH),
  owner: new Int16Array(SNES_MAX_WIDTH),
  list: new Int16Array(128),
});
function snesSpriteLine(
  ppu: VirtualSnesPpu,
  y: number,
  limits: { sprites: number; slivers: number },
  width: number,
  out: SnesSpriteLine,
): number {
  const ix = out.index,
    pr = out.prio,
    owner = out.owner;
  let dropped = 0;
  ix.fill(0);
  owner.fill(-1);
  const sizes = [ppu.spriteSize(false), ppu.spriteSize(true)];
  const oam = ppu.oam;
  // Sprite Y wraps at 256, or 512 on a tall picture.
  const yWrap = ppu.tall ? 511 : 255;
  let count = 0;
  for (let i = 0; i < 128; i++) {
    const hi = (oam[512 + (i >> 2)]! >> ((i & 3) * 2)) & 3;
    const size = sizes[hi >> 1]!;
    const left = ppu.spriteX(i);
    if (left <= -size || left >= width) continue;
    const row = (y - ppu.spriteY(i)) & yWrap;
    if (row >= size) continue;
    if (count === limits.sprites) {
      dropped++;
      continue;
    }
    out.list[count++] = i;
  }
  const tableBase = ppu.obj.chars,
    second = ppu.obj.chars + (ppu.obj.gap + 1) * 0x1000;
  let slivers = 0;
  for (let k = 0; k < count; k++) {
    const i = out.list[k]!;
    const hi = (oam[512 + (i >> 2)]! >> ((i & 3) * 2)) & 3;
    const size = sizes[hi >> 1]!;
    const left = ppu.spriteX(i);
    const attr = oam[i * 4 + 3]!;
    const name = oam[i * 4 + 2]!;
    const base = attr & 1 ? second : tableBase;
    let r = (y - ppu.spriteY(i)) & yWrap;
    if (attr & 0x80) r = size - 1 - r;
    const pal = 128 + ((attr >> 1) & 7) * 16;
    const prio = (attr >> 4) & 3;
    const hflip = attr & 0x40;
    const col0 = name & 15,
      row0 = name >> 4;
    const tileRow = ((row0 + (r >> 3)) & 15) << 4;
    for (let tx = 0; tx < size; tx += 8) {
      const sxl = left + tx;
      if (sxl <= -8 || sxl >= width) continue;
      if (slivers === limits.slivers) {
        dropped++;
        break;
      }
      slivers++;
      const ptx = hflip ? size - 8 - tx : tx;
      const tile = tileRow | ((col0 + (ptx >> 3)) & 15);
      const addr = (base + tile * 16) & 0x7fff;
      const w0 = ppu.vram[(addr + (r & 7)) & 0x7fff]!,
        w1 = ppu.vram[(addr + 8 + (r & 7)) & 0x7fff]!;
      for (let px = 0; px < 8; px++) {
        const x = sxl + px;
        if (x < 0 || x >= width || owner[x]! !== -1) continue;
        const bit = hflip ? px : 7 - px;
        const c =
          ((w0 >> bit) & 1) |
          (((w0 >> (bit + 8)) & 1) << 1) |
          (((w1 >> bit) & 1) << 2) |
          (((w1 >> (bit + 8)) & 1) << 3);
        if (!c) continue;
        owner[x] = i;
        ix[x] = pal + c;
        pr[x] = prio;
      }
    }
  }
  return dropped;
}

// The registers HDMA can change, as they stand on the line being drawn, and the next HDMA
// write to apply.
type LineRegs = {
  scroll: [number, number][];
  fixed: number;
  bright: number;
  main: number;
  sub: number;
  m7: Mode7Regs;
  spans: [WindowSpan, WindowSpan];
  next: number;
};

// The working registers at the top of a frame: copies of the PPU's.
function lineRegs(ppu: VirtualSnesPpu): LineRegs {
  const win = ppu.window;
  return {
    scroll: ppu.bg.map((l) => [l.scrollX, l.scrollY] as [number, number]),
    fixed: ppu.fixedColor,
    bright: ppu.brightness,
    main: ppu.mainScreen,
    sub: ppu.subScreen,
    m7: { ...ppu.mode7 },
    spans: [{ ...win.spans[0] }, { ...win.spans[1] }],
    next: 0,
  };
}

class SnesRenderer {
  // Line buffers, sized for the widest picture; a frame uses the first `w` entries.
  // Per layer: CGRAM index (0 = transparent) and the tile priority bit.
  private readonly bgIndex = [0, 1, 2, 3].map(() => new Uint8Array(SNES_MAX_WIDTH));
  private readonly bgPrio = [0, 1, 2, 3].map(() => new Uint8Array(SNES_MAX_WIDTH));
  private readonly obj = newSnesSpriteLine();
  private readonly mainColor = new Uint8Array(SNES_MAX_WIDTH);
  private readonly mainDepth = new Int8Array(SNES_MAX_WIDTH);
  private readonly mainSource = new Uint8Array(SNES_MAX_WIDTH);
  private readonly subColor = new Uint8Array(SNES_MAX_WIDTH);
  private readonly subDepth = new Int8Array(SNES_MAX_WIDTH);
  private readonly cgram = new Uint16Array(256);
  // Per pixel of the line: bit n = layer n (BG1..BG4, OBJ, color) is inside its window.
  private readonly win = new Uint8Array(SNES_MAX_WIDTH);
  // Width of the frame being rendered.
  private w = SNES_WIDTH;
  // Sprites (or slivers) dropped by the per-line limits in the last frame.
  droppedSprites = 0;

  render(ppu: VirtualSnesPpu, out: Uint8ClampedArray, options: SnesRenderOptions = {}): void {
    const width = ppu.width,
      height = ppu.height;
    this.w = width;
    if (out.length < width * height * 4) throw new RangeError('output too small');
    const limits = snesLineLimits(options.spriteLimit ?? true);
    const hide = options.hideLayers ?? 0;
    this.droppedSprites = 0;
    const cgram = this.cgram;
    cgram.set(ppu.cgram);
    const depth = depthTable(ppu.mode, ppu.bg3Priority);
    const bpp = LAYER_BPP[ppu.mode];
    const regs = lineRegs(ppu);
    const words =
      out.byteOffset % 4 === 0
        ? new Uint32Array(out.buffer, out.byteOffset, width * height)
        : undefined;
    const math = ppu.colorMath;
    const mosaic = Math.max(1, Math.min(16, Math.trunc(ppu.mosaicSize)));
    const winRegs = ppu.window;
    const windowsUsed = winRegs.layers.some((l) => l.w1 || l.w2);

    for (let y = 0; y < height; y++) {
      this.applyHdma(ppu, y, regs);
      const row = y * width;
      if (ppu.forceBlank || regs.bright === 0) {
        this.emit(out, words, row, 0, options.colors);
        continue;
      }
      const { main, sub } = regs;
      const shown = (main | sub) & ~hide;
      const useSub = math.subScreen && math.layers !== 0;
      this.drawBgLine(ppu, y, shown, bpp, mosaic, regs);
      const objShown = (shown & 16) !== 0;
      if (objShown) this.droppedSprites += snesSpriteLine(ppu, y, limits, width, this.obj);
      if (windowsUsed) this.windowLine(winRegs, regs.spans);
      else this.win.fill(0);

      this.compose(
        this.mainColor,
        this.mainDepth,
        this.mainSource,
        main & ~hide,
        depth,
        bpp,
        objShown,
        winRegs.main,
      );
      if (useSub)
        this.compose(
          this.subColor,
          this.subDepth,
          null,
          sub & ~hide,
          depth,
          bpp,
          objShown,
          winRegs.sub,
        );

      // Color math and output.
      this.emitMath(
        out,
        words,
        row,
        cgram,
        regs.fixed,
        regs.bright,
        useSub,
        math,
        options.colors,
        winRegs.clip,
        winRegs.prevent,
      );
    }
  }

  // Applies the HDMA writes for line y (and any before it not yet applied) to the working
  // registers; CGRAM writes go to the frame's CGRAM copy.
  private applyHdma(ppu: VirtualSnesPpu, y: number, regs: LineRegs): void {
    const hdma = ppu.hdma;
    for (; regs.next < hdma.length && hdma[regs.next]!.line <= y; regs.next++) {
      const w = hdma[regs.next]!;
      if (w.target === 'scroll') regs.scroll[w.bg] = [w.x, w.y];
      else if (w.target === 'fixedColor') regs.fixed = w.color & 0x7fff;
      else if (w.target === 'brightness') regs.bright = w.value;
      else if (w.target === 'mode7') {
        regs.m7.a = w.a;
        regs.m7.b = w.b;
        regs.m7.c = w.c;
        regs.m7.d = w.d;
      } else if (w.target === 'cgram') this.cgram[w.index] = w.color & 0x7fff;
      else if (w.target === 'mainScreen') regs.main = w.mask;
      else if (w.target === 'subScreen') regs.sub = w.mask;
      else regs.spans[w.window] = { left: w.left, right: w.right };
    }
  }

  // Draws line y of each shown background into its line buffers, then applies mosaic.
  private drawBgLine(
    ppu: VirtualSnesPpu,
    y: number,
    shown: number,
    bpp: readonly number[],
    mosaic: number,
    regs: LineRegs,
  ): void {
    for (let l = 0; l < 4; l++) {
      if (!bpp[l] || !(shown & (1 << l))) continue;
      const layer = ppu.bg[l]!;
      const my = layer.mosaic && mosaic > 1 ? y - (y % mosaic) : y;
      if (ppu.mode === 7) this.drawMode7(ppu, regs.m7, my);
      else this.drawBg(ppu, l, bpp[l]!, regs.scroll[l]![0], regs.scroll[l]![1], my);
      if (layer.mosaic && mosaic > 1) {
        const ix = this.bgIndex[l]!,
          pr = this.bgPrio[l]!;
        for (let x = 0; x < this.w; x++) {
          const sx = x - (x % mosaic);
          ix[x] = ix[sx]!;
          pr[x] = pr[sx]!;
        }
      }
    }
  }

  // Fills `win` for this line from the window spans and each layer's settings.
  private windowLine(regs: WindowRegs, spans: [WindowSpan, WindowSpan]) {
    const win = this.win;
    const [a, b] = spans;
    for (let x = 0; x < this.w; x++) {
      const in1 = x >= a.left && x <= a.right,
        in2 = x >= b.left && x <= b.right;
      let bits = 0;
      for (let l = 0; l < 6; l++) {
        const lw = regs.layers[l]!;
        if (!lw.w1 && !lw.w2) continue;
        const v1 = in1 !== lw.w1Invert,
          v2 = in2 !== lw.w2Invert;
        let inside: boolean;
        if (!lw.w2) inside = v1;
        else if (!lw.w1) inside = v2;
        else
          inside =
            lw.logic === 'or'
              ? v1 || v2
              : lw.logic === 'and'
                ? v1 && v2
                : lw.logic === 'xor'
                  ? v1 !== v2
                  : v1 === v2;
        if (inside) bits |= 1 << l;
      }
      win[x] = bits;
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
    const win = this.win;
    color.fill(0);
    dep.fill(0);
    if (source) source.fill(BACK);
    for (let l = 0; l < 4; l++) {
      if (!bpp[l] || !(mask & (1 << l))) continue;
      const ix = this.bgIndex[l]!,
        pr = this.bgPrio[l]!;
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

  private emitMath(
    out: Uint8ClampedArray,
    words: Uint32Array | undefined,
    row: number,
    cgram: Uint16Array,
    fixed: number,
    bright: number,
    useSub: boolean,
    math: { layers: number; subtract: boolean; half: boolean },
    colors: Uint16Array | undefined,
    clip: ColorWindowMode,
    prevent: ColorWindowMode,
  ) {
    const mc = this.mainColor,
      src = this.mainSource,
      sc = this.subColor,
      win = this.win;
    for (let x = 0; x < this.w; x++) {
      let c = cgram[mc[x]!]!;
      const s = src[x]!;
      const bit = s === BACK ? 32 : s === OBJ ? 16 : s === OBJ + 2 ? 0 : 1 << s;
      const inColor = (win[x]! & 32) !== 0;
      if (clip !== 'never' && inColorMode(clip, inColor)) c = 0;
      if (math.layers & bit && !(prevent !== 'never' && inColorMode(prevent, inColor))) {
        const subIndex = sc[x]!;
        const subIsBackdrop = !useSub || subIndex === 0;
        const other = useSub && subIndex ? cgram[subIndex]! : fixed;
        // Hardware: halving is skipped when the sub screen shows its backdrop.
        const half = math.half && !(useSub && subIsBackdrop);
        let r = c & 31,
          g = (c >> 5) & 31,
          b = (c >> 10) & 31;
        const r2 = other & 31,
          g2 = (other >> 5) & 31,
          b2 = (other >> 10) & 31;
        if (math.subtract) {
          r = Math.max(0, r - r2);
          g = Math.max(0, g - g2);
          b = Math.max(0, b - b2);
        } else {
          r += r2;
          g += g2;
          b += b2;
        }
        if (half) {
          r >>= 1;
          g >>= 1;
          b >>= 1;
        }
        c = Math.min(31, r) | (Math.min(31, g) << 5) | (Math.min(31, b) << 10);
      }
      if (bright < 15) {
        const k = bright + 1;
        c =
          (((c & 31) * k) >> 4) |
          (((((c >> 5) & 31) * k) >> 4) << 5) |
          (((((c >> 10) & 31) * k) >> 4) << 10);
      }
      if (colors) colors[row + x] = c;
      this.put(out, words, row + x, c);
    }
  }

  private emit(
    out: Uint8ClampedArray,
    words: Uint32Array | undefined,
    row: number,
    color: number,
    colors: Uint16Array | undefined,
  ) {
    for (let x = 0; x < this.w; x++) {
      if (colors) colors[row + x] = color;
      this.put(out, words, row + x, color);
    }
  }

  private put(out: Uint8ClampedArray, words: Uint32Array | undefined, i: number, c: number) {
    const r = expand5(c),
      g = expand5(c >> 5),
      b = expand5(c >> 10);
    if (words)
      words[i] = LITTLE_ENDIAN
        ? ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0
        : ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
    else {
      out[i * 4] = r;
      out[i * 4 + 1] = g;
      out[i * 4 + 2] = b;
      out[i * 4 + 3] = 255;
    }
  }

  // One line of a tiled background into bgIndex/bgPrio.
  private drawBg(ppu: VirtualSnesPpu, l: number, bpp: number, sx: number, sy: number, y: number) {
    const layer = ppu.bg[l]!;
    const vram = ppu.vram;
    const ix = this.bgIndex[l]!,
      pr = this.bgPrio[l]!;
    const tileSize = layer.bigTiles ? 16 : 8;
    const [columns, rows] = mapEntries(layer.mapSize);
    const mapW = columns * tileSize,
      mapH = rows * tileSize;
    const wy = (((sy + y) % mapH) + mapH) % mapH;
    const row = Math.floor(wy / tileSize);
    const fineY = wy % tileSize;
    const words = bpp * 4;
    // Mode 0 gives each BG its own 32 colors; other 2bpp/4bpp layers share 0-127.
    const palBase = ppu.mode === 0 ? l * 32 : 0;
    const palStride = bpp === 2 ? 4 : bpp === 4 ? 16 : 0;
    let x = 0;
    while (x < this.w) {
      const wx = (((sx + x) % mapW) + mapW) % mapW;
      const col = Math.floor(wx / tileSize);
      const entry = vram[ppu.mapAddress(l, col, row)]!;
      let tile = entry & 0x3ff;
      const hflip = entry & 0x4000,
        vflip = entry & 0x8000;
      const prio = entry & 0x2000 ? 1 : 0;
      const pal = palBase + ((entry >> 10) & 7) * palStride;
      let ty = vflip ? tileSize - 1 - fineY : fineY;
      const fx0 = wx % tileSize;
      if (tileSize === 16) {
        if (ty >= 8) tile += 16;
        ty &= 7;
      }
      for (let fx = fx0; fx < tileSize && x < this.w; fx++, x++) {
        let px = hflip ? tileSize - 1 - fx : fx;
        let t = tile;
        if (px >= 8) {
          t += 1;
          px -= 8;
        }
        const base = (layer.chars + (t & 0x3ff) * words) & 0x7fff;
        const bit = 7 - px;
        let c = 0;
        for (let pair = 0; pair < bpp >> 1; pair++) {
          const w = vram[(base + pair * 8 + ty) & 0x7fff]!;
          c |= ((w >> bit) & 1) << (pair * 2);
          c |= ((w >> (bit + 8)) & 1) << (pair * 2 + 1);
        }
        ix[x] = c ? pal + c : 0;
        pr[x] = prio;
      }
    }
  }

  // One line of the Mode 7 plane (128x128 tiles of 8x8, 8bpp) into BG1's buffers.
  // VRAM word i holds map byte i (low) and pixel byte i (high): the map is 128x128 bytes,
  // tile t's pixel (x, y) is the high byte of word t * 64 + y * 8 + x.
  private drawMode7(ppu: VirtualSnesPpu, m: Mode7Regs, y: number) {
    const vram = ppu.vram;
    const ix = this.bgIndex[0]!,
      pr = this.bgPrio[0]!;
    pr.fill(0);
    const a = m.a,
      b = m.b,
      c = m.c,
      d = m.d;
    const x0 = s13(m.centerX),
      y0 = s13(m.centerY),
      hofs = s13(m.scrollX),
      vofs = s13(m.scrollY);
    const sy = m.flipY ? (ppu.tall ? ppu.height - 1 : 255) - y : y;
    const hx = clip10(hofs - x0),
      vy = clip10(vofs - y0);
    const baseX = ((a * hx) & ~63) + ((b * vy) & ~63) + ((b * sy) & ~63) + (x0 << 8);
    const baseY = ((c * hx) & ~63) + ((d * vy) & ~63) + ((d * sy) & ~63) + (y0 << 8);
    for (let x = 0; x < this.w; x++) {
      const sx = m.flipX ? this.w - 1 - x : x;
      const px = (baseX + a * sx) >> 8,
        py = (baseY + c * sx) >> 8;
      const outside = px < 0 || px > 1023 || py < 0 || py > 1023;
      if (outside && m.wrap === 'clear') {
        ix[x] = 0;
        continue;
      }
      const tx = px & 1023,
        ty = py & 1023;
      const tile = outside && m.wrap === 'tile0' ? 0 : vram[(ty >> 3) * 128 + (tx >> 3)]! & 0xff;
      ix[x] = vram[tile * 64 + (ty & 7) * 8 + (tx & 7)]! >> 8;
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
  SnesSpriteLine,
  newSnesSpriteLine,
  snesSpriteLine,
};
