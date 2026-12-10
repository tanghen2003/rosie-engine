// Virtual NES picture unit: the video state a game writes to, without timing emulation.
//
// The game never touches a canvas. It writes pattern data, nametables, palette, OAM and
// scroll here; a renderer turns this state into pixels. All state is plain typed arrays
// and numbers, so it can be snapshotted, hashed and restored.
//
// Address space (14 bits, wraps):
//   0x0000-0x1FFF  pattern tables (CHR), two 4 KiB tables
//   0x2000-0x2FFF  four logical nametables, mapped to physical pages by `mirroring`
//   0x3000-0x3EFF  mirror of 0x2000-0x2EFF
//   0x3F00-0x3FFF  palette RAM (32 entries, repeating); entries 0x10/0x14/0x18/0x1C
//                  are the same cells as 0x00/0x04/0x08/0x0C, as on hardware
import { NesOamEntry } from './OamMemory.js';

type NesMirroring = 'horizontal' | 'vertical' | 'single0' | 'single1' | 'four';

type PpuControl = {
  // Pattern table (0 or 1) used by the background and by 8x8 sprites.
  backgroundTable: number;
  spriteTable: number;
  spriteHeight: 8 | 16;
};
type PpuMask = {
  showBackground: boolean;
  showSprites: boolean;
  // When false, the leftmost 8 pixels of that layer are hidden.
  backgroundLeft: boolean;
  spritesLeft: boolean;
};
type PpuWrite = { address: number; bytes: ArrayLike<number> };
// From `line` (1..239) to the next split, the background uses scroll (x, y) instead of the
// frame scroll. This is the plain-data form of mid-frame scroll writes (status bars, split
// screens), so it is part of snapshots.
type ScrollSplit = { line: number; x: number; y: number };
type PpuSnapshot = {
  chr: number[];
  vram: number[];
  palette: number[];
  oam: number[];
  mirroring: NesMirroring;
  control: PpuControl;
  mask: PpuMask;
  scrollX: number;
  scrollY: number;
  // Optional for snapshots taken before splits existed; missing means none.
  scrollSplits?: ScrollSplit[];
};

const PPU_WIDTH = 256;
const PPU_HEIGHT = 240;
// Scroll coordinates address a 512x480 plane made of the four logical nametables.
const SCROLL_PLANE_WIDTH = 512;
const SCROLL_PLANE_HEIGHT = 480;

// Logical nametable (0..3) → physical 1 KiB page (0..3).
const MIRROR_MAP: Record<NesMirroring, readonly [number, number, number, number]> = {
  horizontal: [0, 0, 1, 1],
  vertical: [0, 1, 0, 1],
  single0: [0, 0, 0, 0],
  single1: [1, 1, 1, 1],
  four: [0, 1, 2, 3],
};

function wrap(v: number, size: number): number {
  return ((Math.trunc(v) % size) + size) % size;
}

function paletteCell(address: number): number {
  const i = address & 31;
  return (i & 0x13) === 0x10 ? i & 0x0f : i;
}

class VirtualPpu {
  readonly chr = new Uint8Array(8192);
  readonly vram = new Uint8Array(4096);
  readonly palette = new Uint8Array(32);
  readonly oam = new Uint8Array(256).fill(0xff);
  mirroring: NesMirroring;
  readonly control: PpuControl = { backgroundTable: 0, spriteTable: 0, spriteHeight: 8 };
  readonly mask: PpuMask = {
    showBackground: true,
    showSprites: true,
    backgroundLeft: true,
    spritesLeft: true,
  };
  scrollX = 0;
  scrollY = 0;
  private splits: ScrollSplit[] = [];
  // Bumped on every change to that region; renderers can use them to skip work.
  readonly revisions = { chr: 0, vram: 0, palette: 0, oam: 0 };

  constructor(mirroring: NesMirroring = 'vertical') {
    this.mirroring = mirroring;
  }

  // Physical byte offset in `vram` for a logical nametable address (0x2000-0x3EFF).
  nametableOffset(address: number): number {
    const a = (address - 0x2000) & 0x0fff;
    return MIRROR_MAP[this.mirroring][a >> 10]! * 1024 + (a & 1023);
  }

  read(address: number): number {
    const a = address & 0x3fff;
    if (a < 0x2000) return this.chr[a]!;
    if (a < 0x3f00) return this.vram[this.nametableOffset(a)]!;
    return this.palette[paletteCell(a)]!;
  }

  // Writes bytes starting at `address`, advancing by `increment` (1 or 32) per byte.
  write(address: number, bytes: ArrayLike<number> | number, increment: 1 | 32 = 1): void {
    const data = typeof bytes === 'number' ? [bytes] : bytes;
    let a = address & 0x3fff;
    let chr = false,
      vram = false,
      pal = false;
    for (let i = 0; i < data.length; i++) {
      const v = data[i]! & 0xff;
      if (a < 0x2000) {
        this.chr[a] = v;
        chr = true;
      } else if (a < 0x3f00) {
        this.vram[this.nametableOffset(a)] = v;
        vram = true;
      } else {
        this.palette[paletteCell(a)] = v & 0x3f;
        pal = true;
      }
      a = (a + increment) & 0x3fff;
    }
    if (chr) this.revisions.chr++;
    if (vram) this.revisions.vram++;
    if (pal) this.revisions.palette++;
  }

  // Applies a list of writes in order (for example the result of a VRAM queue).
  applyWrites(writes: readonly PpuWrite[]): void {
    for (const w of writes) this.write(w.address, w.bytes);
  }

  // Full 256-byte OAM image, as an OAM DMA would copy it.
  setOamBytes(bytes: ArrayLike<number>): void {
    if (bytes.length !== 256) throw new RangeError('OAM image must be 256 bytes');
    for (let i = 0; i < 256; i++) this.oam[i] = bytes[i]! & 0xff;
    this.revisions.oam++;
  }

  // OAM from entries (first 64 used); unused entries are moved off screen (Y = 0xF8...0xFF).
  setOamEntries(entries: readonly NesOamEntry[]): void {
    this.oam.fill(0xff);
    const n = Math.min(64, entries.length);
    for (let i = 0; i < n; i++) {
      const e = entries[i]!;
      this.oam[i * 4] = e.y & 0xff;
      this.oam[i * 4 + 1] = e.tile & 0xff;
      this.oam[i * 4 + 2] = e.attr & 0xe3;
      this.oam[i * 4 + 3] = e.x & 0xff;
    }
    this.revisions.oam++;
  }

  setScroll(x: number, y: number): void {
    this.scrollX = wrap(x, SCROLL_PLANE_WIDTH);
    this.scrollY = wrap(y, SCROLL_PLANE_HEIGHT);
  }

  get scrollSplits(): readonly ScrollSplit[] {
    return this.splits;
  }

  // Replaces the splits. Lines must be increasing integers in 1..239; coordinates wrap to
  // the scroll plane like setScroll. Pass [] to clear. Splits persist until replaced.
  setScrollSplits(splits: readonly ScrollSplit[]): void {
    let last = 0;
    const next = splits.map((s) => {
      if (!Number.isInteger(s.line) || s.line <= last || s.line >= PPU_HEIGHT)
        throw new RangeError('scroll split lines must increase within 1..239');
      last = s.line;
      return { line: s.line, x: wrap(s.x, SCROLL_PLANE_WIDTH), y: wrap(s.y, SCROLL_PLANE_HEIGHT) };
    });
    this.splits = next;
  }

  // Background scroll in effect on a scanline.
  scrollAt(line: number): { x: number; y: number } {
    let x = this.scrollX,
      y = this.scrollY;
    for (const s of this.splits) {
      if (s.line > line) break;
      x = s.x;
      y = s.y;
    }
    return { x, y };
  }

  snapshot(): PpuSnapshot {
    return {
      chr: Array.from(this.chr),
      vram: Array.from(this.vram),
      palette: Array.from(this.palette),
      oam: Array.from(this.oam),
      mirroring: this.mirroring,
      control: { ...this.control },
      mask: { ...this.mask },
      scrollX: this.scrollX,
      scrollY: this.scrollY,
      scrollSplits: this.splits.map((s) => ({ ...s })),
    };
  }

  restore(s: PpuSnapshot): void {
    if (s.chr.length !== 8192 || s.vram.length !== 4096 || s.palette.length !== 32)
      throw new RangeError('invalid PPU snapshot');
    if (s.oam.length !== 256) throw new RangeError('invalid PPU snapshot');
    this.chr.set(s.chr);
    this.vram.set(s.vram);
    this.palette.set(s.palette);
    this.oam.set(s.oam);
    this.mirroring = s.mirroring;
    Object.assign(this.control, s.control);
    Object.assign(this.mask, s.mask);
    this.scrollX = s.scrollX;
    this.scrollY = s.scrollY;
    this.setScrollSplits(s.scrollSplits ?? []);
    this.revisions.chr++;
    this.revisions.vram++;
    this.revisions.palette++;
    this.revisions.oam++;
  }
}

export {
  NesMirroring,
  PpuControl,
  PpuMask,
  PpuWrite,
  ScrollSplit,
  PpuSnapshot,
  PPU_WIDTH,
  PPU_HEIGHT,
  SCROLL_PLANE_WIDTH,
  SCROLL_PLANE_HEIGHT,
  VirtualPpu,
};
