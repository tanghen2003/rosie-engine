// Turns VirtualPpu state into a 256x240 frame.
//
// Per scanline, as on hardware (without cycle timing):
// - Background from the 512x480 scroll plane. Per-scanline scroll comes from the PPU's
//   scroll splits (plain state, kept in snapshots). `scanlineScroll`, a callback, overrides
//   them for a line when it returns a value; it is not part of any snapshot, so state that
//   must survive restore belongs in the splits.
// - Sprites are evaluated in OAM order; only the first 8 on a line are drawn unless
//   `spriteLimit` is false. A sprite's top line is its OAM Y + 1.
// - Among overlapping sprites the lower OAM index wins, even when it is behind the
//   background (so a behind-background sprite still hides later sprites there).
// - Transparent pixels show the backdrop (palette entry 0).
// Not modelled: sprite-0 hit, overflow flag, emphasis/greyscale, mid-scanline changes.
import { VirtualPpu, PPU_WIDTH, PPU_HEIGHT } from './VirtualPpu.js';

type Rgb = readonly number[];
const LITTLE_ENDIAN = new Uint8Array(Uint32Array.of(1).buffer)[0] === 1;
type ScanlineScroll = (line: number) => { x: number; y: number } | undefined;
type PpuRenderOptions = {
  scanlineScroll?: ScanlineScroll;
  spriteLimit?: boolean;
  // Receives the palette RAM value (0..63) of every pixel, for tests and hashing.
  indices?: Uint8Array;
};

class PpuRenderer {
  private readonly bgColor = new Uint8Array(PPU_WIDTH); // 0 = transparent, else 1..3
  private readonly line = new Uint8Array(PPU_WIDTH); // palette RAM index 0..31
  private readonly claimed = new Uint8Array(PPU_WIDTH);
  private readonly selected = new Int16Array(64);
  private readonly lut = new Uint32Array(32);
  // Sprites dropped because a line already had 8 (for diagnostics).
  droppedSprites = 0;

  render(
    ppu: VirtualPpu,
    system: readonly Rgb[],
    out: Uint8ClampedArray,
    options: PpuRenderOptions = {},
  ): void {
    if (out.length < PPU_WIDTH * PPU_HEIGHT * 4) throw new RangeError('output too small');
    const { chr, palette, oam, control, mask } = ppu;
    const limit = options.spriteLimit ?? true;
    const spriteHeight = control.spriteHeight;
    this.droppedSprites = 0;
    // The 32 palette cells resolved to packed RGBA once per frame.
    const lut = this.lut;
    for (let i = 0; i < 32; i++) {
      const rgb = system[palette[i]! & 0x3f]!;
      lut[i] = LITTLE_ENDIAN
        ? (255 << 24) | (rgb[2]! << 16) | (rgb[1]! << 8) | rgb[0]!
        : (rgb[0]! << 24) | (rgb[1]! << 16) | (rgb[2]! << 8) | 255;
    }
    const aligned = out.byteOffset % 4 === 0;
    const words = aligned
      ? new Uint32Array(out.buffer, out.byteOffset, PPU_WIDTH * PPU_HEIGHT)
      : undefined;
    for (let y = 0; y < PPU_HEIGHT; y++) {
      const scroll = options.scanlineScroll?.(y) ?? ppu.scrollAt(y);
      const sx = scroll.x,
        sy = scroll.y;
      this.drawBackground(ppu, y, sx, sy);
      const bg = this.bgColor,
        line = this.line,
        claimed = this.claimed;
      line.set(bg);
      if (mask.showSprites) {
        let count = 0;
        for (let i = 0; i < 64; i++) {
          const top = oam[i * 4]! + 1;
          if (y < top || y >= top + spriteHeight) continue;
          if (count === 8 && limit) {
            this.droppedSprites++;
            continue;
          }
          this.selected[count++] = i;
        }
        claimed.fill(0);
        for (let k = 0; k < count; k++) {
          const i = this.selected[k]!;
          const top = oam[i * 4]! + 1,
            tileByte = oam[i * 4 + 1]!,
            attr = oam[i * 4 + 2]!,
            left = oam[i * 4 + 3]!;
          let row = y - top;
          if (attr & 0x80) row = spriteHeight - 1 - row;
          let base: number;
          if (spriteHeight === 16) {
            const tile = (tileByte & 0xfe) + (row >= 8 ? 1 : 0);
            base = (tileByte & 1) * 4096 + tile * 16 + (row & 7);
          } else base = control.spriteTable * 4096 + tileByte * 16 + row;
          const lo = chr[base]!,
            hi = chr[base + 8]!;
          const behind = attr & 0x20,
            pal = 0x10 + (attr & 3) * 4;
          for (let px = 0; px < 8; px++) {
            const x = left + px;
            if (x >= PPU_WIDTH) break;
            if (claimed[x]) continue;
            const bit = attr & 0x40 ? px : 7 - px;
            const c = ((lo >> bit) & 1) | (((hi >> bit) & 1) << 1);
            if (!c) continue;
            if (x < 8 && !mask.spritesLeft) continue;
            claimed[x] = 1;
            if (behind && bg[x]) continue;
            line[x] = pal + c;
          }
        }
      }
      const row = y * PPU_WIDTH;
      if (options.indices)
        for (let x = 0; x < PPU_WIDTH; x++) options.indices[row + x] = palette[line[x]!]! & 0x3f;
      if (words) for (let x = 0; x < PPU_WIDTH; x++) words[row + x] = lut[line[x]!]!;
      else
        for (let x = 0; x < PPU_WIDTH; x++) {
          const c = lut[line[x]!]!,
            o = (row + x) * 4;
          out[o] = LITTLE_ENDIAN ? c & 255 : c >>> 24;
          out[o + 1] = LITTLE_ENDIAN ? (c >>> 8) & 255 : (c >>> 16) & 255;
          out[o + 2] = LITTLE_ENDIAN ? (c >>> 16) & 255 : (c >>> 8) & 255;
          out[o + 3] = 255;
        }
    }
  }

  // Fills bgColor with palette RAM indices (0 = transparent) for one scanline.
  private drawBackground(ppu: VirtualPpu, y: number, sx: number, sy: number) {
    const bg = this.bgColor;
    if (!ppu.mask.showBackground) {
      bg.fill(0);
      return;
    }
    const { chr, vram } = ppu;
    const tableBase = ppu.control.backgroundTable * 4096;
    const wy = (((sy + y) % 480) + 480) % 480;
    const ntRow = wy >= 240 ? 2 : 0,
      ly = wy >= 240 ? wy - 240 : wy,
      ty = ly >> 3,
      fineY = ly & 7;
    let x = 0;
    while (x < PPU_WIDTH) {
      const wx = (sx + x) & 511;
      const nt = ntRow + (wx >> 8),
        lx = wx & 255,
        tx = lx >> 3;
      const page = ppu.nametableOffset(0x2000 + nt * 1024);
      const tile = vram[page + ty * 32 + tx]!;
      const attr = vram[page + 960 + (ty >> 2) * 8 + (tx >> 2)]!;
      const pal = ((attr >> ((tx & 2 ? 2 : 0) + (ty & 2 ? 4 : 0))) & 3) * 4;
      const lo = chr[tableBase + tile * 16 + fineY]!,
        hi = chr[tableBase + tile * 16 + fineY + 8]!;
      for (let fx = lx & 7; fx < 8 && x < PPU_WIDTH; fx++, x++) {
        const bit = 7 - fx;
        const c = ((lo >> bit) & 1) | (((hi >> bit) & 1) << 1);
        bg[x] = c ? pal + c : 0;
      }
    }
    if (!ppu.mask.backgroundLeft) bg.fill(0, 0, 8);
  }
}

export { PpuRenderer, PpuRenderOptions, ScanlineScroll };
