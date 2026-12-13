// The HDMA writes of a frame turned into one value per picture row, for SnesStage (the
// render2d translation): scroll, fixed colour, brightness, screens, Mode 7 matrices, window
// spans, the backdrop colour and CGRAM changes.
import { rgba } from '@rosie-engine/render2d';
import { VirtualSnesPpu, BgMode } from './VirtualSnesPpu.js';
import { expand5 } from './SnesColor.js';

const rgb555 = (c: number) => rgba(expand5(c), expand5(c >> 5), expand5(c >> 10));

// A run of rows with one BG mode and the same layer addresses (HDMA 'mode' / 'bgRegs').
type RowSegment = {
  y0: number;
  y1: number;
  mode: BgMode;
  bg3Priority: boolean;
  bg: { tilemap: number; chars: number }[];
};

// The registers HDMA can change, one value per picture row.
type Rows = {
  segments: RowSegment[];
  scrollX: Int32Array[];
  scrollY: Int32Array[];
  fixed: number[];
  bright: number[];
  main: Uint8Array;
  sub: Uint8Array;
  matrices: [number, number, number, number][] | null;
  spans: [{ left: number; right: number }[], { left: number; right: number }[]];
  backdrop: Uint16Array;
  cgram: { line: number; index: number; color: number }[];
};

// Applies HDMA row by row, as SnesRenderer does.
function stageRows(ppu: VirtualSnesPpu): Rows {
  const H = ppu.height;
  const r: Rows = {
    segments: [],
    scrollX: [0, 1, 2, 3].map(() => new Int32Array(H)),
    scrollY: [0, 1, 2, 3].map(() => new Int32Array(H)),
    fixed: [],
    bright: [],
    main: new Uint8Array(H),
    sub: new Uint8Array(H),
    matrices: null,
    spans: [[], []],
    backdrop: new Uint16Array(H),
    cgram: [],
  };
  const scroll = ppu.bg.map((l) => [l.scrollX, l.scrollY]);
  let fixed = ppu.fixedColor,
    bright = ppu.brightness,
    main = ppu.mainScreen,
    sub = ppu.subScreen,
    cg0 = ppu.cgram[0]!;
  const m7: [number, number, number, number] = [ppu.mode7.a, ppu.mode7.b, ppu.mode7.c, ppu.mode7.d];
  const spans = ppu.window.spans.map((s) => ({ ...s }));
  const hdma = ppu.hdma;
  const matrices: [number, number, number, number][] = [];
  let h = 0,
    m7Changed = false;
  let seg: RowSegment = {
    y0: 0,
    y1: H,
    mode: ppu.mode,
    bg3Priority: ppu.bg3Priority,
    bg: ppu.bg.map((l) => ({ tilemap: l.tilemap, chars: l.chars })),
  };
  r.segments.push(seg);
  // Starts a new segment at row y (or reuses the current one if it has no rows yet).
  const split = (y: number) => {
    if (seg.y0 === y) return;
    seg.y1 = y;
    seg = { ...seg, y0: y, y1: H, bg: seg.bg.map((b) => ({ ...b })) };
    r.segments.push(seg);
  };
  for (let y = 0; y < H; y++) {
    for (; h < hdma.length && hdma[h]!.line <= y; h++) {
      const w = hdma[h]!;
      if (w.target === 'scroll') scroll[w.bg] = [w.x, w.y];
      else if (w.target === 'fixedColor') fixed = w.color & 0x7fff;
      else if (w.target === 'brightness') bright = w.value;
      else if (w.target === 'mode7') {
        m7[0] = w.a;
        m7[1] = w.b;
        m7[2] = w.c;
        m7[3] = w.d;
        m7Changed = true;
      } else if (w.target === 'cgram') {
        r.cgram.push({ line: y, index: w.index, color: rgb555(w.color & 0x7fff) });
        if (w.index === 0) cg0 = w.color & 0x7fff;
      } else if (w.target === 'mainScreen') main = w.mask;
      else if (w.target === 'subScreen') sub = w.mask;
      else if (w.target === 'mode') {
        split(y);
        seg.mode = w.mode;
        if (w.bg3Priority !== undefined) seg.bg3Priority = w.bg3Priority;
      } else if (w.target === 'bgRegs') {
        split(y);
        if (w.tilemap !== undefined) seg.bg[w.bg]!.tilemap = w.tilemap;
        if (w.chars !== undefined) seg.bg[w.bg]!.chars = w.chars;
      } else spans[w.window] = { left: w.left, right: w.right };
    }
    for (let l = 0; l < 4; l++) {
      r.scrollX[l]![y] = scroll[l]![0]!;
      r.scrollY[l]![y] = scroll[l]![1]!;
    }
    r.fixed.push(fixed);
    r.bright.push(bright);
    r.main[y] = main;
    r.sub[y] = sub;
    matrices.push([m7[0], m7[1], m7[2], m7[3]]);
    r.spans[0].push({ ...spans[0]! });
    r.spans[1].push({ ...spans[1]! });
    r.backdrop[y] = cg0;
  }
  if (m7Changed) r.matrices = matrices;
  return r;
}

export { RowSegment, Rows, stageRows, rgb555 };
