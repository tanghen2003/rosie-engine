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
//
// Bigger picture (a ROSIE extension, not NES hardware): `width` may be any integer from 256
// (default) to 640 and `height` from 240 (default) to 360, e.g. 427x240 or 640x360 for 16:9.
// A size that is not a multiple of 8 shows part of the last tile row or column, as a
// scrolled picture does.
// - Plane: up to width 432 the picture shows more of the usual 512x480 scroll plane, which
//   still leaves 80 or more columns off screen to stream new tiles into. Wider pictures get
//   a 1024x480 plane of eight nametables with memory of their own (`mirroring` is then
//   ignored). Logical tables 0-3 keep their usual place and addresses (the left 512x480);
//   4-7 are the right half in the same order, reached through `readTable`/`writeTable` or
//   TileLayer, since the PPU address space has room for four tables only.
// - Sprites: on a wide picture X has ten bits (`oamXHigh`, 0..1023, so a negative X is off
//   screen at the right of that range); on a tall one Y has nine (`oamYHigh`, 0..511).
//   At 256x240 X and Y are one byte each, as on hardware.
// Line writes: `setLineWrites` takes mask, pattern table and palette changes from the start
// of a scanline, as plain data kept in snapshots (see PpuLineWrites). They need the option
// `lineWrites: NES_LINE_WRITES`, so games without them do not bundle that code.
import { NesOamEntry } from './OamMemory.js';
import type { PpuLineWrite, LineWriteSupport, PpuLineCursor } from './PpuLineWrites.js';
import type { ChrBanks, ChrBanksSnapshot } from './ChrBanks.js';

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
  // Greyscale (colour index & 0x30) and emphasis (0..7: bit 0 red, 1 green, 2 blue); see
  // NesEmphasis. Optional: missing means off, and snapshots hold them only when on.
  greyscale?: boolean;
  emphasis?: number;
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
  // Only present when there are line writes.
  lineWrites?: PpuLineWrite[];
  // Only present with a CHR ROM: its bank numbers and hash.
  chrBanks?: ChrBanksSnapshot;
  // Only present for a bigger picture; missing means 256x240 and no extra X/Y bits.
  width?: number;
  oamXHigh?: number[];
  height?: number;
  oamYHigh?: number[];
};
// `chr`: a CHR ROM switched in banks (a ChrBanks of its own; it is not bundled unless a
// game makes one); without it, 8 KiB of pattern RAM.
// `lineWrites`: NES_LINE_WRITES (PpuLineWrites) to take line writes; without it the PPU
// refuses them, and snapshots that hold some.
type VirtualPpuOptions = {
  width?: number;
  height?: number;
  chr?: ChrBanks;
  lineWrites?: LineWriteSupport;
};

const PPU_WIDTH = 256;
const PPU_HEIGHT = 240;
const PPU_MIN_WIDTH = 256;
const PPU_MAX_WIDTH = 640;
const PPU_MIN_HEIGHT = 240;
const PPU_MAX_HEIGHT = 360;
// Scroll coordinates address a 512x480 plane made of the four logical nametables
// (1024x480 and eight tables for a picture wider than WIDE_PLANE_FROM - 1).
const SCROLL_PLANE_WIDTH = 512;
const SCROLL_PLANE_HEIGHT = 480;
const WIDE_PLANE_FROM = 433;

// Logical nametable (0..3) → physical 1 KiB page (0..3).
const MIRROR_MAP: Record<NesMirroring, readonly [number, number, number, number]> = {
  horizontal: [0, 0, 1, 1],
  vertical: [0, 1, 0, 1],
  single0: [0, 0, 0, 0],
  single1: [1, 1, 1, 1],
  four: [0, 1, 2, 3],
};

// Palette RAM cell of a palette address or index: 32 cells repeating, and 0x10, 0x14, 0x18,
// 0x1C are the same cells as 0x00, 0x04, 0x08, 0x0C.
function paletteCell(index: number): number {
  const i = index & 31;
  return (i & 0x13) === 0x10 ? i & 0x0f : i;
}

function wrap(v: number, size: number): number {
  return ((Math.trunc(v) % size) + size) % size;
}

// The mask as snapshots hold it: greyscale and emphasis only when on, so snapshots of
// games that never use them stay as they were.
function snapshotMask(m: PpuMask): PpuMask {
  const { greyscale, emphasis, ...s } = m;
  const out: PpuMask = s;
  if (greyscale) out.greyscale = true;
  if (emphasis! & 7) out.emphasis = emphasis! & 7;
  return out;
}
function restoreMask(m: PpuMask, s: PpuMask): void {
  delete m.greyscale;
  delete m.emphasis;
  Object.assign(m, snapshotMask(s));
}

class VirtualPpu {
  readonly chr = new Uint8Array(8192);
  // Nametable memory: four 1 KiB pages, eight with a 1024-wide plane.
  readonly vram: Uint8Array;
  readonly palette = new Uint8Array(32);
  readonly oam = new Uint8Array(256).fill(0xff);
  // Bits 8-9 of each sprite's X (0..3), on a wide picture; always 0 at width 256.
  readonly oamXHigh = new Uint8Array(64);
  // Bit 8 of each sprite's Y (0 or 1), on a tall picture; always 0 at height 240.
  readonly oamYHigh = new Uint8Array(64);
  // Picture size in pixels.
  readonly width: number;
  readonly height: number;
  // Scroll plane size: 512x480, or 1024x480 for a picture wider than 432.
  readonly planeWidth: number;
  readonly planeHeight = SCROLL_PLANE_HEIGHT;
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
  private writes: PpuLineWrite[] = [];
  private readonly lineSupport: LineWriteSupport | null;
  // CHR ROM banks, or null for plain pattern RAM (the default).
  readonly chrBanks: ChrBanks | null;
  // Bumped on every change to that region; renderers can use them to skip work.
  readonly revisions = { chr: 0, vram: 0, palette: 0, oam: 0 };

  constructor(mirroring: NesMirroring = 'vertical', options: VirtualPpuOptions = {}) {
    const width = options.width ?? PPU_WIDTH,
      height = options.height ?? PPU_HEIGHT;
    if (!Number.isInteger(width) || width < PPU_MIN_WIDTH || width > PPU_MAX_WIDTH)
      throw new RangeError(
        `PPU width ${width}: must be an integer in ${PPU_MIN_WIDTH}..${PPU_MAX_WIDTH}`,
      );
    if (!Number.isInteger(height) || height < PPU_MIN_HEIGHT || height > PPU_MAX_HEIGHT)
      throw new RangeError(
        `PPU height ${height}: must be an integer in ${PPU_MIN_HEIGHT}..${PPU_MAX_HEIGHT}`,
      );
    this.width = width;
    this.height = height;
    this.planeWidth = width >= WIDE_PLANE_FROM ? 2 * SCROLL_PLANE_WIDTH : SCROLL_PLANE_WIDTH;
    this.vram = new Uint8Array(this.planeWidth === SCROLL_PLANE_WIDTH ? 4096 : 8192);
    this.mirroring = mirroring;
    if (this.tall) this.oamYHigh.fill(1);
    this.chrBanks = options.chr ?? null;
    this.chrBanks?.attach(this.chr);
    this.lineSupport = options.lineWrites ?? null;
  }

  // Shows CHR ROM bank `bank` in pattern slot `slot` (needs the `chr` option).
  setChrBank(slot: number, bank: number): void {
    if (!this.chrBanks) throw new RangeError('setChrBank needs a CHR ROM (the chr option)');
    this.chrBanks.map(slot, bank, this.chr);
    this.revisions.chr++;
  }

  // Wider than 256 / taller than 240: sprite X / Y have extra bits.
  get wide(): boolean {
    return this.width !== PPU_WIDTH;
  }
  get tall(): boolean {
    return this.height !== PPU_HEIGHT;
  }
  // Number of logical nametables: 4, or 8 with a 1024-wide plane.
  get tables(): number {
    return this.vram.length >> 10;
  }

  // Screen X of sprite `index` (0..63): 0..255, or 0..1023 on a wide picture.
  spriteX(index: number): number {
    return this.oam[index * 4 + 3]! | (this.oamXHigh[index]! << 8);
  }
  // OAM Y of sprite `index` (its top line is Y + 1): 0..255, or 0..511 on a tall picture.
  spriteY(index: number): number {
    return this.oam[index * 4]! | (this.oamYHigh[index]! << 8);
  }

  // Logical nametable at plane tile column `column` and row `row` (already wrapped):
  // 0 1 / 2 3 on the left 512x480, 4 5 / 6 7 on the right half of a 1024-wide plane.
  tableAt(column: number, row: number): number {
    return (column >> 6) * 4 + (row >= 30 ? 2 : 0) + ((column >> 5) & 1);
  }

  // Physical byte offset in `vram` of logical nametable `table` (0..tables-1).
  tableOffset(table: number): number {
    if (this.tables === 8) return (table & 7) * 1024;
    return MIRROR_MAP[this.mirroring][table & 3]! * 1024;
  }

  // Physical byte offset in `vram` for a logical nametable address (0x2000-0x3EFF).
  nametableOffset(address: number): number {
    const a = (address - 0x2000) & 0x0fff;
    return this.tableOffset(a >> 10) + (a & 1023);
  }

  // A byte of logical nametable `table` at `offset` (0..1023), for any table.
  readTable(table: number, offset: number): number {
    return this.vram[this.tableOffset(table) + (offset & 1023)]!;
  }

  // Writes bytes into logical nametable `table` from `offset`, advancing by `increment`
  // (1 or 32) and wrapping inside the table. Reaches tables 4-7 too, unlike `write`.
  writeTable(
    table: number,
    offset: number,
    bytes: ArrayLike<number> | number,
    increment: 1 | 32 = 1,
  ): void {
    if (!Number.isInteger(table) || table < 0 || table >= this.tables)
      throw new RangeError(`nametable ${table}`);
    const data = typeof bytes === 'number' ? [bytes] : bytes;
    const base = this.tableOffset(table);
    let o = offset & 1023;
    for (let i = 0; i < data.length; i++) {
      this.vram[base + o] = data[i]! & 0xff;
      o = (o + increment) & 1023;
    }
    this.revisions.vram++;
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
    if (this.chrBanks)
      for (let i = 0, a = address & 0x3fff; i < data.length; i++, a = (a + increment) & 0x3fff)
        if (a < 0x2000) throw new RangeError('the pattern tables are CHR ROM: use setChrBank');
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
    this.oamXHigh.fill(0);
    // The image holds one Y byte: on a tall picture, sprites hidden at 240 lines (Y 239 and
    // up) are moved below the taller picture so they stay hidden.
    for (let i = 0; i < 64; i++) this.oamYHigh[i] = this.tall && this.oam[i * 4]! >= 239 ? 1 : 0;
    this.revisions.oam++;
  }

  // OAM from entries (first 64 used); unused entries are moved off screen (Y = 0xFF, or
  // 511 on a tall picture). On a wide picture X keeps ten bits (0..1023, so a negative X
  // is off screen at the right of that range); on a tall one Y keeps nine (0..511). At
  // 256x240 both keep eight, as on hardware.
  setOamEntries(entries: readonly NesOamEntry[]): void {
    this.oam.fill(0xff);
    this.oamXHigh.fill(0);
    this.oamYHigh.fill(this.tall ? 1 : 0);
    const wide = this.wide,
      tall = this.tall;
    const n = Math.min(64, entries.length);
    for (let i = 0; i < n; i++) {
      const e = entries[i]!;
      this.oam[i * 4] = e.y & 0xff;
      this.oam[i * 4 + 1] = e.tile & 0xff;
      this.oam[i * 4 + 2] = e.attr & 0xe3;
      this.oam[i * 4 + 3] = e.x & 0xff;
      this.oamXHigh[i] = wide ? (e.x >> 8) & 3 : 0;
      this.oamYHigh[i] = tall ? (e.y >> 8) & 1 : 0;
    }
    this.revisions.oam++;
  }

  setScroll(x: number, y: number): void {
    this.scrollX = wrap(x, this.planeWidth);
    this.scrollY = wrap(y, SCROLL_PLANE_HEIGHT);
  }

  get scrollSplits(): readonly ScrollSplit[] {
    return this.splits;
  }

  // Replaces the splits. Lines must be increasing integers in 1..height-1; coordinates
  // wrap to the scroll plane like setScroll. Pass [] to clear. Splits persist until replaced.
  setScrollSplits(splits: readonly ScrollSplit[]): void {
    this.splits = this.checkSplits(splits);
  }

  private checkSplits(splits: readonly ScrollSplit[]): ScrollSplit[] {
    let last = 0;
    return splits.map((s) => {
      if (!Number.isInteger(s.line) || s.line <= last || s.line >= this.height)
        throw new RangeError(`scroll split lines must increase within 1..${this.height - 1}`);
      last = s.line;
      return { line: s.line, x: wrap(s.x, this.planeWidth), y: wrap(s.y, SCROLL_PLANE_HEIGHT) };
    });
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

  get lineWrites(): readonly PpuLineWrite[] {
    return this.writes;
  }

  // Replaces the line writes: each from the start of its line (1..height-1, not
  // decreasing) to the end of the frame. Pass [] to clear. They persist until replaced.
  setLineWrites(writes: readonly PpuLineWrite[]): void {
    this.writes = this.checkLineWrites(writes);
  }

  private checkLineWrites(writes: readonly PpuLineWrite[]): PpuLineWrite[] {
    if (!writes.length) return [];
    if (!this.lineSupport)
      throw new RangeError('line writes need the PPU option lineWrites: NES_LINE_WRITES');
    return this.lineSupport.check(writes, this.height, this.chrBanks);
  }

  // A new cursor over the line writes, for renderers; null without the lineWrites option.
  newLineCursor(): PpuLineCursor | null {
    return this.lineSupport?.cursor() ?? null;
  }

  snapshot(): PpuSnapshot {
    const s: PpuSnapshot = {
      chr: Array.from(this.chr),
      vram: Array.from(this.vram),
      palette: Array.from(this.palette),
      oam: Array.from(this.oam),
      mirroring: this.mirroring,
      control: { ...this.control },
      mask: snapshotMask(this.mask),
      scrollX: this.scrollX,
      scrollY: this.scrollY,
      scrollSplits: this.splits.map((s) => ({ ...s })),
    };
    // Left out when unused, so default snapshots (and their hashes) stay as they were.
    if (this.writes.length) s.lineWrites = structuredClone(this.writes);
    if (this.chrBanks) s.chrBanks = this.chrBanks.snapshot();
    if (this.wide) {
      s.width = this.width;
      s.oamXHigh = Array.from(this.oamXHigh);
    }
    if (this.tall) {
      s.height = this.height;
      s.oamYHigh = Array.from(this.oamYHigh);
    }
    return s;
  }

  // Checks the whole snapshot before it changes anything: a refused one leaves the PPU as
  // it was.
  restore(s: PpuSnapshot): void {
    const { splits, writes } = this.checkSnapshot(s);
    this.chr.set(s.chr);
    if (s.chrBanks) this.chrBanks!.restore(s.chrBanks, this.chr);
    this.vram.set(s.vram);
    this.palette.set(s.palette);
    this.oam.set(s.oam);
    for (let i = 0; i < 64; i++) {
      this.oamXHigh[i] = (s.oamXHigh?.[i] ?? 0) & 3;
      this.oamYHigh[i] = (s.oamYHigh?.[i] ?? 0) & 1;
    }
    this.mirroring = s.mirroring;
    Object.assign(this.control, s.control);
    restoreMask(this.mask, s.mask);
    this.scrollX = s.scrollX;
    this.scrollY = s.scrollY;
    this.splits = splits;
    this.writes = writes;
    this.revisions.chr++;
    this.revisions.vram++;
    this.revisions.palette++;
    this.revisions.oam++;
  }

  // The checks of restore(); returns the checked splits and line writes.
  private checkSnapshot(s: PpuSnapshot): { splits: ScrollSplit[]; writes: PpuLineWrite[] } {
    const width = s.width ?? PPU_WIDTH,
      height = s.height ?? PPU_HEIGHT;
    if (width !== this.width || height !== this.height)
      throw new RangeError(
        `PPU snapshot is ${width}x${height}, this PPU ${this.width}x${this.height}`,
      );
    if (s.chr.length !== 8192 || s.vram.length !== this.vram.length || s.palette.length !== 32)
      throw new RangeError('invalid PPU snapshot');
    if (s.oam.length !== 256) throw new RangeError('invalid PPU snapshot');
    if ((this.wide && s.oamXHigh?.length !== 64) || (this.tall && s.oamYHigh?.length !== 64))
      throw new RangeError('invalid PPU snapshot');
    if (!s.chrBanks !== !this.chrBanks)
      throw new RangeError(`PPU snapshot ${s.chrBanks ? 'has' : 'has no'} CHR ROM banks`);
    if (s.chrBanks) this.chrBanks!.checkSnapshot(s.chrBanks);
    return {
      splits: this.checkSplits(s.scrollSplits ?? []),
      writes: this.checkLineWrites(s.lineWrites ?? []),
    };
  }
}

export {
  NesMirroring,
  PpuControl,
  PpuMask,
  PpuWrite,
  ScrollSplit,
  PpuSnapshot,
  VirtualPpuOptions,
  PPU_WIDTH,
  PPU_HEIGHT,
  PPU_MIN_WIDTH,
  PPU_MAX_WIDTH,
  PPU_MIN_HEIGHT,
  PPU_MAX_HEIGHT,
  WIDE_PLANE_FROM,
  SCROLL_PLANE_WIDTH,
  paletteCell,
  SCROLL_PLANE_HEIGHT,
  VirtualPpu,
};
