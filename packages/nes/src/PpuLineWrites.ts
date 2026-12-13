// PPU register writes from the start of a scanline, as plain data (like the SNES's HDMA).
//
// Real games change PPU registers during the frame in the horizontal blank between two
// lines (after a sprite-0 hit or a mapper's scanline IRQ), so the change shows from the next
// line on. ROSIE keeps that as a list of writes, each from the start of its `line` to the
// end of the frame, so it is part of snapshots and needs no timing:
// - 'mask': any PpuMask field (layers on or off, left-8 clipping, greyscale, emphasis);
// - 'control': the background or sprite pattern table (8x8 sprites);
// - 'chrBank': CHR ROM bank `bank` in pattern slot `slot` (with the VirtualPpu `chr`
//   option), as mappers with a scanline counter switch banks under a status bar;
// - 'palette': one palette RAM cell (0..31, with the hardware's mirroring of 0x10, 0x14,
//   0x18 and 0x1C). On hardware a game must blank the picture for that line to write the
//   palette; ROSIE does not draw that blank line.
// Scroll changes stay in the PPU's scroll splits. The sprite height cannot change mid-frame.
// A write applies to everything drawn on its line, sprites included (the hardware fetches
// a line's sprite patterns one line earlier; ROSIE's lines are what the picture shows).
// Writes in the middle of a line are not modelled: they need the PPU's dot timing.
// The writes do not change the PPU's own mask, control and palette: those are the state at
// the top of the frame.
// A PPU takes line writes only with the option `lineWrites: NES_LINE_WRITES`, so the check
// and the cursor below are bundled only by games that use them.
import { PpuControl, PpuMask, paletteCell } from './VirtualPpu.js';
import type { ChrBanks } from './ChrBanks.js';

type PpuLineWrite =
  | { line: number; target: 'mask'; mask: Partial<PpuMask> }
  | { line: number; target: 'control'; backgroundTable?: number; spriteTable?: number }
  | { line: number; target: 'palette'; index: number; value: number }
  | { line: number; target: 'chrBank'; slot: number; bank: number };

// What a cursor starts from: the PPU's state at the top of the frame.
type LineRegsSource = {
  readonly mask: PpuMask;
  readonly control: PpuControl;
  readonly palette: Uint8Array;
  readonly chr: Uint8Array;
  readonly chrBanks: ChrBanks | null;
  readonly lineWrites: readonly PpuLineWrite[];
};

// The fields each target takes and their largest value (-1: a boolean).
const FIELDS: Record<string, Record<string, number>> = {
  mask: {
    showBackground: -1,
    showSprites: -1,
    backgroundLeft: -1,
    spritesLeft: -1,
    greyscale: -1,
    emphasis: 7,
  },
  control: { backgroundTable: 1, spriteTable: 1 },
  palette: { index: 31, value: 63 },
  chrBank: { slot: 7, bank: 0xffff },
};

// A checked copy of one write.
function checkWrite(w: PpuLineWrite, at: string): PpuLineWrite {
  const fields = FIELDS[w.target];
  if (!fields) throw new RangeError(`${at}: target ${w.target}`);
  if (w.target === 'mask' && (typeof w.mask !== 'object' || w.mask === null))
    throw new RangeError(`${at}: a mask write needs a mask`);
  const src = (w.target === 'mask' ? w.mask : w) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(src)) {
    if (w.target !== 'mask' && (k === 'line' || k === 'target')) continue;
    const max = fields[k],
      v = src[k];
    const good =
      max !== undefined &&
      (max < 0
        ? typeof v === 'boolean'
        : Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max);
    if (!good) throw new RangeError(`${at}: ${w.target} field ${k}`);
    out[k] = v;
  }
  if ((w.target === 'palette' || w.target === 'chrBank') && Object.keys(out).length < 2)
    throw new RangeError(`${at}: a ${w.target} write needs both fields`);
  return (
    w.target === 'mask'
      ? { line: w.line, target: 'mask', mask: out }
      : { line: w.line, target: w.target, ...out }
  ) as PpuLineWrite;
}

// Checked copies of `writes`: lines are integers in 1..height-1 and do not decrease;
// bank writes need `banks` (the PPU's CHR ROM) and must name a slot and bank it has.
function checkLineWrites(
  writes: readonly PpuLineWrite[],
  height: number,
  banks: ChrBanks | null = null,
): PpuLineWrite[] {
  let last = 1;
  return writes.map((w, i) => {
    const at = `line write ${i}`;
    if (!Number.isInteger(w.line) || w.line < last || w.line >= height)
      throw new RangeError(`${at}: lines must not decrease within 1..${height - 1}`);
    last = w.line;
    const c = checkWrite(w, at);
    if (c.target === 'chrBank') {
      if (!banks) throw new RangeError(`${at}: chrBank needs a CHR ROM`);
      banks.check(c.slot, c.bank);
    }
    return c;
  });
}

// The registers in effect line by line: start() at the top of the frame, then advance(y)
// for y = 0, 1, ... in order. Objects are reused from frame to frame.
class PpuLineCursor {
  readonly mask: PpuMask = {
    showBackground: true,
    showSprites: true,
    backgroundLeft: true,
    spritesLeft: true,
  };
  readonly control: PpuControl = { backgroundTable: 0, spriteTable: 0, spriteHeight: 8 };
  readonly palette = new Uint8Array(32);
  // The pattern window: the PPU's own, or a copy when a line write switches banks.
  chr: Uint8Array = new Uint8Array(0);
  // Made the first time a frame switches banks.
  private ownChr: Uint8Array | null = null;
  private banks: ChrBanks | null = null;
  private writes: readonly PpuLineWrite[] = [];
  private next = 0;

  start(ppu: LineRegsSource): this {
    const m = this.mask,
      s = ppu.mask;
    m.showBackground = s.showBackground;
    m.showSprites = s.showSprites;
    m.backgroundLeft = s.backgroundLeft;
    m.spritesLeft = s.spritesLeft;
    m.greyscale = !!s.greyscale;
    m.emphasis = (s.emphasis ?? 0) & 7;
    Object.assign(this.control, ppu.control);
    this.palette.set(ppu.palette);
    this.writes = ppu.lineWrites;
    this.next = 0;
    this.banks = ppu.chrBanks;
    this.chr = ppu.chr;
    if (this.writes.some((w) => w.target === 'chrBank')) {
      this.ownChr ??= new Uint8Array(8192);
      this.ownChr.set(ppu.chr);
      this.chr = this.ownChr;
    }
    return this;
  }

  // Applies the writes of lines up to `line`. Returns whether any was applied.
  advance(line: number): boolean {
    const ws = this.writes;
    let any = false;
    for (; this.next < ws.length && ws[this.next]!.line <= line; this.next++) {
      const w = ws[this.next]!;
      any = true;
      if (w.target === 'mask') Object.assign(this.mask, w.mask);
      else if (w.target === 'palette') this.palette[paletteCell(w.index)] = w.value;
      else if (w.target === 'chrBank') this.banks!.copy(w.slot, w.bank, this.chr);
      else {
        if (w.backgroundTable !== undefined) this.control.backgroundTable = w.backgroundTable;
        if (w.spriteTable !== undefined) this.control.spriteTable = w.spriteTable;
      }
    }
    return any;
  }
}

// What the VirtualPpu option `lineWrites` takes: the check of a list and the cursor the
// renderers walk the lines with.
type LineWriteSupport = {
  check(writes: readonly PpuLineWrite[], height: number, banks: ChrBanks | null): PpuLineWrite[];
  cursor(): PpuLineCursor;
};
const NES_LINE_WRITES: LineWriteSupport = {
  check: checkLineWrites,
  cursor: () => new PpuLineCursor(),
};

export {
  PpuLineWrite,
  LineRegsSource,
  LineWriteSupport,
  NES_LINE_WRITES,
  checkLineWrites,
  PpuLineCursor,
};
