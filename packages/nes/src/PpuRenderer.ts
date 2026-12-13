// Turns VirtualPpu state into a frame of `ppu.width` x `ppu.height` (256x240 by default).
//
// Per scanline, as on hardware (without cycle timing):
// - Background from the 512x480 scroll plane (1024x480 for a picture wider than 432). Per-scanline scroll comes from the PPU's
//   scroll splits (plain state, kept in snapshots). `scanlineScroll`, a callback, overrides
//   them for a line when it returns a value; it is not part of any snapshot, so state that
//   must survive restore belongs in the splits.
// - Sprites are evaluated in OAM order; only the first 8 on a line are drawn unless
//   `spriteLimit` is false (no limit) or a number (that many per line, 1..64; a wider
//   picture may want more than 8). A sprite's top line is its OAM Y + 1.
// - Among overlapping sprites the lower OAM index wins, even when it is behind the
//   background (so a behind-background sprite still hides later sprites there).
// - Transparent pixels show the backdrop (palette entry 0).
// - Sprite-0 hit: the first pixel (in scan order) where an opaque pixel of OAM sprite 0
//   meets an opaque background pixel, with both enabled and outside the left-8 clipping,
//   never on the picture's last column (x 255 at the default width). `sprite0Hit` holds it
//   after each render (null when there was none), for ports that place a split there.
// - Sprite overflow flag: `spriteOverflow` holds the first line the hardware's (buggy)
//   sprite evaluation finds overflowing (it sets the flag while drawing the line before),
//   or null (see NesSpriteEval).
// - Greyscale and emphasis (mask bits) change every colour, backdrop included; `system`
//   may hold 64 colours or 512 (eight emphasis sets), see NesEmphasis.
// - Line writes (ppu.lineWrites): mask, pattern tables and palette from a line on.
// Not modelled: changes in the middle of a line.
import { VirtualPpu, PPU_MAX_WIDTH, PpuControl, PpuMask } from './VirtualPpu.js';
import { PpuLineCursor } from './PpuLineWrites.js';
import { nesSpriteOverflow } from './NesSpriteEval.js';
import { maskedColor } from './NesEmphasis.js';

type Rgb = readonly number[];
// The registers a line is drawn with: the PPU's own, or a PpuLineCursor's.
type LineRegs = { readonly mask: PpuMask; readonly control: PpuControl; readonly chr: Uint8Array };
const LITTLE_ENDIAN = new Uint8Array(Uint32Array.of(1).buffer)[0] === 1;
// true: 8 per line, as on hardware. false: no limit. A number: that many per line (1..64).
type SpriteLimit = boolean | number;
function spritesPerLineLimit(limit: SpriteLimit): number {
  if (limit === true) return 8;
  if (limit === false) return 64;
  if (!Number.isInteger(limit) || limit < 1 || limit > 64)
    throw new RangeError(`sprite limit ${limit}: must be true, false or 1..64`);
  return limit;
}
type ScanlineScroll = (line: number) => { x: number; y: number } | undefined;
type PpuRenderOptions = {
  scanlineScroll?: ScanlineScroll;
  spriteLimit?: SpriteLimit;
  // Receives the colour index (0..63) of every pixel, after greyscale, for tests and
  // hashing. Emphasis is not part of it.
  indices?: Uint8Array;
};

// One picture line's sprites, as the PPU picks them (shared with the render2d translation).
// Each column is one byte: the palette RAM index (17..31) of the sprite pixel that wins it
// (LINE_INDEX bits; 0 for none), LINE_BEHIND when that sprite is behind the background,
// LINE_ZERO when OAM sprite 0 has an opaque pixel there (for the sprite-0 hit).
const LINE_INDEX = 0x1f,
  LINE_BEHIND = 0x20,
  LINE_ZERO = 0x40;
type SpriteLine = {
  pixels: Uint8Array;
  selected: Int16Array;
  // Columns from..to-1 hold every sprite pixel of the line; outside them pixels are 0.
  from: number;
  to: number;
};
const newSpriteLine = (): SpriteLine => ({
  pixels: new Uint8Array(PPU_MAX_WIDTH),
  selected: new Int16Array(64),
  from: 0,
  to: 0,
});

// Fills `out` for line y: sprites in OAM order, the first `perLine` on the line; the lower
// OAM index wins a column even when it is behind the background. Returns how many were
// dropped by the limit. Nothing (and 0) when sprites are off. Mask and sprite pattern table
// come from `regs` (the PPU's own by default; a line cursor's with line writes).
function nesSpriteLine(
  ppu: VirtualPpu,
  y: number,
  perLine: number,
  width: number,
  out: SpriteLine,
  regs: LineRegs = ppu,
): number {
  const { oam, oamXHigh, oamYHigh } = ppu,
    { control, mask, chr } = regs;
  const { pixels, selected } = out;
  // Clear only what the last line wrote.
  pixels.fill(0, out.from, out.to);
  out.from = out.to = 0;
  if (!mask.showSprites) return 0;
  const spriteHeight = control.spriteHeight;
  let count = 0,
    dropped = 0;
  for (let i = 0; i < 64; i++) {
    const top = (oam[i * 4]! | (oamYHigh[i]! << 8)) + 1;
    if (y < top || y >= top + spriteHeight) continue;
    if (count === perLine) {
      dropped++;
      continue;
    }
    selected[count++] = i;
  }
  let from = width,
    to = 0;
  for (let k = 0; k < count; k++) {
    const i = selected[k]!;
    const top = (oam[i * 4]! | (oamYHigh[i]! << 8)) + 1,
      tileByte = oam[i * 4 + 1]!,
      attr = oam[i * 4 + 2]!,
      left = oam[i * 4 + 3]! | (oamXHigh[i]! << 8);
    let row = y - top;
    if (attr & 0x80) row = spriteHeight - 1 - row;
    let base: number;
    if (spriteHeight === 16) {
      const tile = (tileByte & 0xfe) + (row >= 8 ? 1 : 0);
      base = (tileByte & 1) * 4096 + tile * 16 + (row & 7);
    } else base = control.spriteTable * 4096 + tileByte * 16 + row;
    const lo = chr[base]!,
      hi = chr[base + 8]!;
    const flags =
      (0x10 + (attr & 3) * 4) | (attr & 0x20 ? LINE_BEHIND : 0) | (i === 0 ? LINE_ZERO : 0);
    for (let px = 0; px < 8; px++) {
      const x = left + px;
      if (x >= width) break;
      if (pixels[x]) continue;
      const bit = attr & 0x40 ? px : 7 - px;
      const c = ((lo >> bit) & 1) | (((hi >> bit) & 1) << 1);
      if (!c) continue;
      if (x < 8 && !mask.spritesLeft) continue;
      pixels[x] = flags + c;
      if (x < from) from = x;
      if (x >= to) to = x + 1;
    }
  }
  if (to > from) {
    out.from = from;
    out.to = to;
  }
  return dropped;
}

class PpuRenderer {
  // Sized for the widest picture; a frame uses the first `ppu.width` entries.
  private readonly bgColor = new Uint8Array(PPU_MAX_WIDTH); // 0 = transparent, else 1..15
  private readonly line = new Uint8Array(PPU_MAX_WIDTH); // palette RAM index 0..31
  private readonly sprites = newSpriteLine();
  private readonly lut = new Uint32Array(32);
  private readonly regs = new PpuLineCursor();
  // Sprites dropped because a line was already full (for diagnostics).
  droppedSprites = 0;
  // Where sprite 0 first hit the background in the last frame, or null.
  sprite0Hit: { x: number; y: number } | null = null;
  // The first line on which the sprite overflow flag was set in the last frame, or null.
  spriteOverflow: number | null = null;

  render(
    ppu: VirtualPpu,
    system: readonly Rgb[],
    out: Uint8ClampedArray,
    options: PpuRenderOptions = {},
  ): void {
    const width = ppu.width,
      height = ppu.height;
    if (out.length < width * height * 4) throw new RangeError('output too small');
    const perLine = spritesPerLineLimit(options.spriteLimit ?? true);
    this.droppedSprites = 0;
    this.sprite0Hit = null;
    this.spriteOverflow = nesSpriteOverflow(ppu);
    // Registers line by line: the frame's state plus the line writes so far.
    const regs = this.regs.start(ppu);
    this.fillLut(regs, system);
    const aligned = out.byteOffset % 4 === 0;
    const words = aligned ? new Uint32Array(out.buffer, out.byteOffset, width * height) : undefined;
    for (let y = 0; y < height; y++) {
      if (regs.advance(y)) this.fillLut(regs, system);
      const scroll = options.scanlineScroll?.(y) ?? ppu.scrollAt(y);
      nesBackgroundLine(ppu, y, scroll.x, scroll.y, width, this.bgColor, regs);
      this.line.set(this.bgColor.subarray(0, width));
      this.droppedSprites += nesSpriteLine(ppu, y, perLine, width, this.sprites, regs);
      this.mergeSprites(y, width, regs.mask.showBackground);
      this.writeRow(y * width, width, out, words, options.indices, regs);
    }
  }

  // The 32 palette cells resolved to packed RGBA, under the mask's greyscale and emphasis.
  private fillLut(regs: PpuLineCursor, system: readonly Rgb[]): void {
    const lut = this.lut;
    for (let i = 0; i < 32; i++) {
      const rgb = maskedColor(system, regs.palette[i]!, regs.mask);
      lut[i] = LITTLE_ENDIAN
        ? (255 << 24) | (rgb[2]! << 16) | (rgb[1]! << 8) | rgb[0]!
        : (rgb[0]! << 24) | (rgb[1]! << 16) | (rgb[2]! << 8) | 255;
    }
  }

  // Puts the line's sprite pixels over (or behind) the background and finds sprite-0 hit.
  private mergeSprites(y: number, width: number, bgOn: boolean): void {
    const sp = this.sprites,
      bg = this.bgColor,
      line = this.line;
    for (let x = sp.from; x < sp.to; x++) {
      const p = sp.pixels[x]!;
      if (!p) continue;
      if (p & LINE_ZERO && bgOn && bg[x] && x !== width - 1 && !this.sprite0Hit)
        this.sprite0Hit = { x, y };
      if (!(p & LINE_BEHIND && bg[x])) line[x] = p & LINE_INDEX;
    }
  }

  // Writes one finished line as RGBA (and colour indices when asked).
  private writeRow(
    row: number,
    width: number,
    out: Uint8ClampedArray,
    words: Uint32Array | undefined,
    indices: Uint8Array | undefined,
    regs: PpuLineCursor,
  ): void {
    const line = this.line,
      lut = this.lut;
    if (indices) {
      const im = regs.mask.greyscale ? 0x30 : 0x3f,
        palette = regs.palette;
      for (let x = 0; x < width; x++) indices[row + x] = palette[line[x]!]! & im;
    }
    if (words) for (let x = 0; x < width; x++) words[row + x] = lut[line[x]!]!;
    else
      for (let x = 0; x < width; x++) {
        const c = lut[line[x]!]!,
          o = (row + x) * 4;
        out[o] = LITTLE_ENDIAN ? c & 255 : c >>> 24;
        out[o + 1] = LITTLE_ENDIAN ? (c >>> 8) & 255 : (c >>> 16) & 255;
        out[o + 2] = LITTLE_ENDIAN ? (c >>> 16) & 255 : (c >>> 8) & 255;
        out[o + 3] = 255;
      }
  }
}

// Fills `bg` with palette RAM indices (0 = transparent, else 1..15) for picture line y
// scrolled by (sx, sy), with the background pattern table and mask in `regs` (the PPU's own
// by default). Shared with the render2d translation.
function nesBackgroundLine(
  ppu: VirtualPpu,
  y: number,
  sx: number,
  sy: number,
  width: number,
  bg: Uint8Array,
  regs: LineRegs = ppu,
): void {
  if (!regs.mask.showBackground) {
    bg.fill(0, 0, width);
    return;
  }
  const { vram } = ppu,
    chr = regs.chr;
  const tableBase = regs.control.backgroundTable * 4096;
  const wy = (((sy + y) % 480) + 480) % 480;
  const ntRow = wy >= 240 ? 2 : 0,
    ly = wy >= 240 ? wy - 240 : wy,
    ty = ly >> 3,
    fineY = ly & 7;
  const planeMask = ppu.planeWidth - 1;
  let x = 0;
  while (x < width) {
    const wx = (sx + x) & planeMask;
    // Tables 0 1 / 2 3 on the left 512 pixels, 4 5 / 6 7 on the right (wide plane).
    const nt = (wx >> 9) * 4 + ntRow + ((wx >> 8) & 1),
      lx = wx & 255,
      tx = lx >> 3;
    const page = ppu.tableOffset(nt);
    const tile = vram[page + ty * 32 + tx]!;
    const attr = vram[page + 960 + (ty >> 2) * 8 + (tx >> 2)]!;
    const pal = ((attr >> ((tx & 2 ? 2 : 0) + (ty & 2 ? 4 : 0))) & 3) * 4;
    const lo = chr[tableBase + tile * 16 + fineY]!,
      hi = chr[tableBase + tile * 16 + fineY + 8]!;
    for (let fx = lx & 7; fx < 8 && x < width; fx++, x++) {
      const bit = 7 - fx;
      const c = ((lo >> bit) & 1) | (((hi >> bit) & 1) << 1);
      bg[x] = c ? pal + c : 0;
    }
  }
  if (!regs.mask.backgroundLeft) bg.fill(0, 0, 8);
}

export {
  PpuRenderer,
  PpuRenderOptions,
  ScanlineScroll,
  SpriteLimit,
  spritesPerLineLimit,
  SpriteLine,
  LINE_INDEX,
  LINE_BEHIND,
  LINE_ZERO,
  newSpriteLine,
  nesSpriteLine,
  nesBackgroundLine,
  LineRegs,
};
