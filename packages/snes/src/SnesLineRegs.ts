// Per-frame and per-line register state for SnesRenderer: the mode's priority order and
// layer depths, and the working copy of the registers HDMA changes line by line.
import { VirtualSnesPpu, WindowSpan, Mode7Regs, BgMode } from './VirtualSnesPpu.js';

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

// Applies the HDMA writes for line y (and any before it not yet applied) to the working
// registers; CGRAM writes go to the frame's CGRAM copy `cgram`.
function applyHdma(ppu: VirtualSnesPpu, y: number, regs: LineRegs, cgram: Uint16Array): void {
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
    } else if (w.target === 'cgram') cgram[w.index] = w.color & 0x7fff;
    else if (w.target === 'mainScreen') regs.main = w.mask;
    else if (w.target === 'subScreen') regs.sub = w.mask;
    else regs.spans[w.window] = { left: w.left, right: w.right };
  }
}

export { depthTable, LAYER_BPP, LineRegs, lineRegs, applyHdma };
