// The inner loops of the rasterizer: one row (span) of a triangle at a time. PolyRaster
// steps the edges and calls one of these per row. Every loop is integer only: colors and
// texture coordinates step in 16.16, gouraud colors are 8 bits per channel dithered down
// to 5, and texels are looked up as clut[texel] (a direct-color texture uses an identity
// table), where 0 is transparent and bit 15 marks a semi-transparent texel.
import { PolyTexture, PolyVertex, SemiMode } from './PolyTypes.js';

// The semi-transparent modes' codes, as blend15 and spanSemi take them (0 is opaque).
const SEMI_CODES: Readonly<Record<SemiMode, number>> = {
  blend: 1,
  add: 2,
  subtract: 3,
  quarter: 4,
};

const DITHER = [-4, 0, -3, 1, 2, -2, 3, -1, -3, 1, -4, 0, 3, -1, 2, -2];
const NO_DITHER = new Array<number>(16).fill(0);

const clamp5 = (v: number) => (v < 0 ? 0 : v > 31 ? 31 : v);

// One row of a triangle: the span's ends and the attributes at both ends (color, texture
// coordinates and the fog color added after texturing).
// prettier-ignore
const span = {
  xl: 0, xr: 0,
  lr: 0, lg: 0, lb: 0, lu: 0, lv: 0, lfr: 0, lfg: 0, lfb: 0,
  rr: 0, rg: 0, rb: 0, ru: 0, rv: 0, rfr: 0, rfg: 0, rfb: 0,
};

// What edges() interpolates.
const NEED_COLOR = 1,
  NEED_UV = 2,
  NEED_FOG = 4;

// A value at row offset t along an edge from p to q of height d.
const at = (p: number, q: number, t: number, d: number) => p + Math.trunc(((q - p) * t) / d);

// Fills `span` for one row from the long edge a→c (row offset ta of dac) and the short
// edge s0→s1 (ts of ds), with the attributes `need` asks for.
function edges(
  a: PolyVertex,
  c: PolyVertex,
  ta: number,
  dac: number,
  s0: PolyVertex,
  s1: PolyVertex,
  ts: number,
  ds: number,
  need: number,
): void {
  const s = span;
  let xl = at(a.x, c.x, ta, dac),
    xr = at(s0.x, s1.x, ts, ds);
  // prettier-ignore
  let lr = 0, lg = 0, lb = 0, lu = 0, lv = 0, rr = 0, rg = 0, rb = 0, ru = 0, rv = 0;
  if (need & NEED_COLOR) {
    lr = at(a.r, c.r, ta, dac);
    lg = at(a.g, c.g, ta, dac);
    lb = at(a.b, c.b, ta, dac);
    rr = at(s0.r, s1.r, ts, ds);
    rg = at(s0.g, s1.g, ts, ds);
    rb = at(s0.b, s1.b, ts, ds);
  }
  if (need & NEED_UV) {
    lu = at(a.u, c.u, ta, dac);
    lv = at(a.v, c.v, ta, dac);
    ru = at(s0.u, s1.u, ts, ds);
    rv = at(s0.v, s1.v, ts, ds);
  }
  const swap = xl > xr;
  if (swap) {
    // prettier-ignore
    [xl, xr, lr, rr, lg, rg, lb, rb, lu, ru, lv, rv] = [xr, xl, rr, lr, rg, lg, rb, lb, ru, lu, rv, lv];
  }
  if (need & NEED_FOG) fogEdges(a, c, ta, dac, s0, s1, ts, ds, swap);
  s.xl = xl;
  s.xr = xr;
  s.lr = lr;
  s.lg = lg;
  s.lb = lb;
  s.lu = lu;
  s.lv = lv;
  s.rr = rr;
  s.rg = rg;
  s.rb = rb;
  s.ru = ru;
  s.rv = rv;
}

// The fog color at both ends of the row, for 'texture-fog'.
function fogEdges(
  a: PolyVertex,
  c: PolyVertex,
  ta: number,
  dac: number,
  s0: PolyVertex,
  s1: PolyVertex,
  ts: number,
  ds: number,
  swap: boolean,
): void {
  const L = [
    at(a.fr ?? 0, c.fr ?? 0, ta, dac),
    at(a.fg ?? 0, c.fg ?? 0, ta, dac),
    at(a.fb ?? 0, c.fb ?? 0, ta, dac),
  ];
  const R = [
    at(s0.fr ?? 0, s1.fr ?? 0, ts, ds),
    at(s0.fg ?? 0, s1.fg ?? 0, ts, ds),
    at(s0.fb ?? 0, s1.fb ?? 0, ts, ds),
  ];
  const [l, r] = swap ? [R, L] : [L, R];
  [span.lfr, span.lfg, span.lfb] = l as [number, number, number];
  [span.rfr, span.rfg, span.rfb] = r as [number, number, number];
}

// Mixes color f into the picture's color b: 1 half and half (B/2 + F/2), 2 added (B + F),
// 3 taken away (B - F), 4 a quarter added (B + F/4); channels stop at 0 and 31.
function blend15(b: number, f: number, k: number): number {
  if (k === 1) return ((b >> 1) & 0x3def) + ((f >> 1) & 0x3def);
  const br = b & 31,
    bg = (b >> 5) & 31,
    bb = (b >> 10) & 31;
  let fr = f & 31,
    fg = (f >> 5) & 31,
    fb = (f >> 10) & 31;
  if (k === 4) [fr, fg, fb] = [fr >> 2, fg >> 2, fb >> 2];
  if (k === 3) return clamp5(br - fr) | (clamp5(bg - fg) << 5) | (clamp5(bb - fb) << 10);
  return clamp5(br + fr) | (clamp5(bg + fg) << 5) | (clamp5(bb + fb) << 10);
}

// The arguments of every span loop: pixels, row start, x0..x1 to fill, skip (x0 - the
// span's left end), the span's length, the dither table and row, the flat color, the
// texture and the semi-transparency (0 none, else blend15's k).
type SpanFill = (
  px: Uint16Array,
  row: number,
  x0: number,
  x1: number,
  skip: number,
  len: number,
  dt: readonly number[],
  drow: number,
  flat: number,
  tex: PolyTexture | undefined,
  k: number,
) => void;

// A 16.16 stepper for one attribute across the span.
const step = (l: number, r: number, len: number) => Math.trunc(((r - l) << 16) / len);

const spanFlat: SpanFill = (px, row, x0, x1, _skip, _len, _dt, _drow, flat) => {
  px.fill(flat, row + x0, row + x1);
};

// One color mixed into the picture (the one-color semi-transparent modes).
const spanSemi: SpanFill = (px, row, x0, x1, _skip, _len, _dt, _drow, flat, _tex, k) => {
  if (k === 1) {
    const f = (flat >> 1) & 0x3def;
    for (let i = row + x0; i < row + x1; i++) px[i] = ((px[i]! >> 1) & 0x3def) + f;
    return;
  }
  if (k === 2) {
    const fr = flat & 31,
      fg = (flat >> 5) & 31,
      fb = (flat >> 10) & 31;
    for (let i = row + x0; i < row + x1; i++) {
      const c = px[i]!,
        r = (c & 31) + fr,
        g = ((c >> 5) & 31) + fg,
        b = ((c >> 10) & 31) + fb;
      px[i] = (r > 31 ? 31 : r) | ((g > 31 ? 31 : g) << 5) | ((b > 31 ? 31 : b) << 10);
    }
    return;
  }
  for (let i = row + x0; i < row + x1; i++) px[i] = blend15(px[i]!, flat, k);
};

const spanGouraud: SpanFill = (px, row, x0, x1, skip, len, dt, drow, _flat, _tex, k) => {
  const s = span;
  const dr = step(s.lr, s.rr, len),
    dg = step(s.lg, s.rg, len),
    db = step(s.lb, s.rb, len);
  let r = (s.lr << 16) + dr * skip,
    g = (s.lg << 16) + dg * skip,
    b = (s.lb << 16) + db * skip;
  for (let x = x0; x < x1; x++) {
    const d = dt[drow | (x & 3)]!;
    const c =
      clamp5(((r >> 16) + d) >> 3) |
      (clamp5(((g >> 16) + d) >> 3) << 5) |
      (clamp5(((b >> 16) + d) >> 3) << 10);
    px[row + x] = k ? blend15(px[row + x]!, c, k) : c;
    r += dr;
    g += dg;
    b += db;
  }
};

const spanTexture: SpanFill = (px, row, x0, x1, skip, len, _dt, _drow, _flat, tex, k) => {
  const s = span,
    { texels, clut, shift, ox = 0, oy = 0 } = tex!,
    tw = tex!.w - 1,
    th = tex!.h - 1;
  const du = step(s.lu, s.ru, len),
    dv = step(s.lv, s.rv, len);
  let u = (s.lu << 16) + du * skip,
    v = (s.lv << 16) + dv * skip;
  for (let x = x0; x < x1; x++) {
    const c = clut[texels[((oy + ((v >> 16) & th)) << shift) | (ox + ((u >> 16) & tw))]!]!;
    if (c) px[row + x] = k && c & 0x8000 ? blend15(px[row + x]!, c, k) : c & 0x7fff;
    u += du;
    v += dv;
  }
};

const spanTextureShaded: SpanFill = (px, row, x0, x1, skip, len, dt, drow, _flat, tex, k) => {
  const s = span,
    { texels, clut, shift, ox = 0, oy = 0 } = tex!,
    tw = tex!.w - 1,
    th = tex!.h - 1;
  const du = step(s.lu, s.ru, len),
    dv = step(s.lv, s.rv, len),
    dr = step(s.lr, s.rr, len),
    dg = step(s.lg, s.rg, len),
    db = step(s.lb, s.rb, len);
  let u = (s.lu << 16) + du * skip,
    v = (s.lv << 16) + dv * skip,
    r = (s.lr << 16) + dr * skip,
    g = (s.lg << 16) + dg * skip,
    b = (s.lb << 16) + db * skip;
  for (let x = x0; x < x1; x++) {
    const col = clut[texels[((oy + ((v >> 16) & th)) << shift) | (ox + ((u >> 16) & tw))]!]!;
    if (col) {
      const d = dt[drow | (x & 3)]! >> 2;
      const c =
        clamp5((((col & 31) * (r >> 16)) >> 7) + d) |
        (clamp5(((((col >> 5) & 31) * (g >> 16)) >> 7) + d) << 5) |
        (clamp5(((((col >> 10) & 31) * (b >> 16)) >> 7) + d) << 10);
      px[row + x] = k && col & 0x8000 ? blend15(px[row + x]!, c, k) : c;
    }
    u += du;
    v += dv;
    r += dr;
    g += dg;
    b += db;
  }
};

// Texel times the color / 128, plus a fog color (8 bits per channel) added after.
const spanTextureFog: SpanFill = (px, row, x0, x1, skip, len, dt, drow, _flat, tex, k) => {
  const s = span,
    { texels, clut, shift, ox = 0, oy = 0 } = tex!,
    tw = tex!.w - 1,
    th = tex!.h - 1;
  const du = step(s.lu, s.ru, len),
    dv = step(s.lv, s.rv, len),
    dr = step(s.lr, s.rr, len),
    dg = step(s.lg, s.rg, len),
    db = step(s.lb, s.rb, len),
    dfr = step(s.lfr, s.rfr, len),
    dfg = step(s.lfg, s.rfg, len),
    dfb = step(s.lfb, s.rfb, len);
  let u = (s.lu << 16) + du * skip,
    v = (s.lv << 16) + dv * skip,
    r = (s.lr << 16) + dr * skip,
    g = (s.lg << 16) + dg * skip,
    b = (s.lb << 16) + db * skip,
    fr = (s.lfr << 16) + dfr * skip,
    fg = (s.lfg << 16) + dfg * skip,
    fb = (s.lfb << 16) + dfb * skip;
  for (let x = x0; x < x1; x++) {
    const col = clut[texels[((oy + ((v >> 16) & th)) << shift) | (ox + ((u >> 16) & tw))]!]!;
    if (col) {
      const d = dt[drow | (x & 3)]!;
      const c =
        clamp5(((((col & 31) * (r >> 16)) >> 4) + (fr >> 16) + d) >> 3) |
        (clamp5((((((col >> 5) & 31) * (g >> 16)) >> 4) + (fg >> 16) + d) >> 3) << 5) |
        (clamp5((((((col >> 10) & 31) * (b >> 16)) >> 4) + (fb >> 16) + d) >> 3) << 10);
      px[row + x] = k && col & 0x8000 ? blend15(px[row + x]!, c, k) : c;
    }
    u += du;
    v += dv;
    r += dr;
    g += dg;
    b += db;
    fr += dfr;
    fg += dfg;
    fb += dfb;
  }
};

export {
  SEMI_CODES,
  DITHER,
  NO_DITHER,
  NEED_COLOR,
  NEED_UV,
  NEED_FOG,
  SpanFill,
  span,
  edges,
  blend15,
  spanFlat,
  spanSemi,
  spanGouraud,
  spanTexture,
  spanTextureShaded,
  spanTextureFog,
};
