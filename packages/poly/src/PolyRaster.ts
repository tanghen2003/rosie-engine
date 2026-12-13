// A software triangle rasterizer in the style of the 32-bit consoles, drawing into a
// Framebuffer15:
// - integer vertex coordinates; edges and attributes are stepped with integer division,
//   so the result is exact and the same everywhere;
// - textures are affine (no perspective correction): coordinates interpolate in screen
//   space, which is what makes textures swim on large slanted faces;
// - textures are 16-color tables of BGR555 colors, index 0 transparent;
// - gouraud colors are 8 bits per channel, dithered with a 4x4 ordered matrix down to 5;
// - two semi-transparent modes: half the color over half the picture (B/2 + F/2) and the
//   color added (B + F, each channel stopping at full).
// There is no depth buffer: the caller decides the order (see OrderingTable).
import { Framebuffer15, rgb15 } from './Framebuffer15.js';

const DITHER = [-4, 0, -3, 1, 2, -2, 3, -1, -3, 1, -4, 0, 3, -1, 2, -2];

// A corner: screen position, 8-bit color (r, g, b) and texture coordinates (u, v).
type PolyVertex = { x: number; y: number; r: number; g: number; b: number; u: number; v: number };
// A texture: w x h texels (powers of two, w = 1 << shift), each an index into `clut`.
type PolyTexture = {
  w: number;
  h: number;
  shift: number;
  texels: Uint8Array;
  clut: Uint16Array;
};
// 'flat': one color. 'gouraud': colors blended and dithered. 'texture': texels as they are.
// 'texture-shaded': texel times the color / 128 (128 leaves it, up to 255 is twice as
// bright). 'blend' and 'add': one color, half over half of the picture or added to it.
// The one-color modes take the color of the top corner: give every corner that color.
type PolyMode = 'flat' | 'gouraud' | 'texture' | 'texture-shaded' | 'blend' | 'add';

const MODES: Record<PolyMode, number> = {
  flat: 0,
  gouraud: 1,
  texture: 2,
  'texture-shaded': 3,
  blend: 4,
  add: 5,
};

const clamp5 = (v: number) => (v < 0 ? 0 : v > 31 ? 31 : v);

// One row of a triangle: the span's ends and the attributes at both ends.
const span = { xl: 0, xr: 0, lr: 0, lg: 0, lb: 0, lu: 0, lv: 0, rr: 0, rg: 0, rb: 0, ru: 0, rv: 0 };

// A value at row offset t along an edge from p to q of height d.
const at = (p: number, q: number, t: number, d: number) => p + Math.trunc(((q - p) * t) / d);

// Fills `span` for one row from the long edge a→c (row offset ta of dac) and the short
// edge s0→s1 (ts of ds), with the attributes mode m needs.
function edges(
  a: PolyVertex,
  c: PolyVertex,
  ta: number,
  dac: number,
  s0: PolyVertex,
  s1: PolyVertex,
  ts: number,
  ds: number,
  m: number,
): void {
  const s = span;
  let xl = at(a.x, c.x, ta, dac),
    xr = at(s0.x, s1.x, ts, ds);
  // prettier-ignore
  let lr = 0, lg = 0, lb = 0, lu = 0, lv = 0, rr = 0, rg = 0, rb = 0, ru = 0, rv = 0;
  if (m === 1 || m === 3) {
    lr = at(a.r, c.r, ta, dac);
    lg = at(a.g, c.g, ta, dac);
    lb = at(a.b, c.b, ta, dac);
    rr = at(s0.r, s1.r, ts, ds);
    rg = at(s0.g, s1.g, ts, ds);
    rb = at(s0.b, s1.b, ts, ds);
  }
  if (m === 2 || m === 3) {
    lu = at(a.u, c.u, ta, dac);
    lv = at(a.v, c.v, ta, dac);
    ru = at(s0.u, s1.u, ts, ds);
    rv = at(s0.v, s1.v, ts, ds);
  }
  if (xl > xr) {
    // prettier-ignore
    [xl, xr, lr, rr, lg, rg, lb, rb, lu, ru, lv, rv] = [xr, xl, rr, lr, rg, lg, rb, lb, ru, lu, rv, lv];
  }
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

// Span loops, one per mode: pixels, row start, x0..x1 to fill, skip (x0 - the span's left
// end), the span's length, the dither row, the flat color and the texture.
type SpanFill = (
  px: Uint16Array,
  row: number,
  x0: number,
  x1: number,
  skip: number,
  len: number,
  drow: number,
  flat: number,
  tex: PolyTexture | undefined,
) => void;

const spanFlat: SpanFill = (px, row, x0, x1, _skip, _len, _drow, flat) => {
  px.fill(flat, row + x0, row + x1);
};

const spanGouraud: SpanFill = (px, row, x0, x1, skip, len, drow) => {
  const s = span;
  const dr = Math.trunc(((s.rr - s.lr) << 16) / len),
    dg = Math.trunc(((s.rg - s.lg) << 16) / len),
    db = Math.trunc(((s.rb - s.lb) << 16) / len);
  let r = (s.lr << 16) + dr * skip,
    g = (s.lg << 16) + dg * skip,
    b = (s.lb << 16) + db * skip;
  for (let x = x0; x < x1; x++) {
    const d = DITHER[drow | (x & 3)]!;
    px[row + x] =
      clamp5(((r >> 16) + d) >> 3) |
      (clamp5(((g >> 16) + d) >> 3) << 5) |
      (clamp5(((b >> 16) + d) >> 3) << 10);
    r += dr;
    g += dg;
    b += db;
  }
};

const spanTexture: SpanFill = (px, row, x0, x1, skip, len, _drow, _flat, tex) => {
  const s = span,
    { texels, clut, shift } = tex!,
    tw = tex!.w - 1,
    th = tex!.h - 1;
  const du = Math.trunc(((s.ru - s.lu) << 16) / len),
    dv = Math.trunc(((s.rv - s.lv) << 16) / len);
  let u = (s.lu << 16) + du * skip,
    v = (s.lv << 16) + dv * skip;
  for (let x = x0; x < x1; x++) {
    const t = texels[(((v >> 16) & th) << shift) | ((u >> 16) & tw)]!;
    if (t) px[row + x] = clut[t]!;
    u += du;
    v += dv;
  }
};

const spanTextureShaded: SpanFill = (px, row, x0, x1, skip, len, drow, _flat, tex) => {
  const s = span,
    { texels, clut, shift } = tex!,
    tw = tex!.w - 1,
    th = tex!.h - 1;
  const du = Math.trunc(((s.ru - s.lu) << 16) / len),
    dv = Math.trunc(((s.rv - s.lv) << 16) / len),
    dr = Math.trunc(((s.rr - s.lr) << 16) / len),
    dg = Math.trunc(((s.rg - s.lg) << 16) / len),
    db = Math.trunc(((s.rb - s.lb) << 16) / len);
  let u = (s.lu << 16) + du * skip,
    v = (s.lv << 16) + dv * skip,
    r = (s.lr << 16) + dr * skip,
    g = (s.lg << 16) + dg * skip,
    b = (s.lb << 16) + db * skip;
  for (let x = x0; x < x1; x++) {
    const t = texels[(((v >> 16) & th) << shift) | ((u >> 16) & tw)]!;
    if (t) {
      const col = clut[t]!,
        d = DITHER[drow | (x & 3)]! >> 2;
      px[row + x] =
        clamp5((((col & 31) * (r >> 16)) >> 7) + d) |
        (clamp5(((((col >> 5) & 31) * (g >> 16)) >> 7) + d) << 5) |
        (clamp5(((((col >> 10) & 31) * (b >> 16)) >> 7) + d) << 10);
    }
    u += du;
    v += dv;
    r += dr;
    g += dg;
    b += db;
  }
};

const spanBlend: SpanFill = (px, row, x0, x1, _skip, _len, _drow, flat) => {
  const f = (flat >> 1) & 0x3def;
  for (let i = row + x0; i < row + x1; i++) px[i] = ((px[i]! >> 1) & 0x3def) + f;
};

const spanAdd: SpanFill = (px, row, x0, x1, _skip, _len, _drow, flat) => {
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
};

const SPANS: SpanFill[] = [
  spanFlat,
  spanGouraud,
  spanTexture,
  spanTextureShaded,
  spanBlend,
  spanAdd,
];

// Draws one triangle; corners in any order. The texture is needed by the texture modes.
function triangle(
  fb: Framebuffer15,
  mode: PolyMode,
  a: PolyVertex,
  b: PolyVertex,
  c: PolyVertex,
  tex?: PolyTexture,
): void {
  const m = MODES[mode];
  if (m === undefined) throw new RangeError(`poly mode ${String(mode)}`);
  if ((m === 2 || m === 3) && !tex) throw new RangeError(`poly mode ${mode} needs a texture`);
  if (a.y > b.y) [a, b] = [b, a];
  if (b.y > c.y) [b, c] = [c, b];
  if (a.y > b.y) [a, b] = [b, a];
  const W = fb.width,
    y0 = Math.max(a.y, 0),
    y1 = Math.min(c.y, fb.height);
  if (y0 >= y1 || a.y === c.y) return;
  fb.triangles++;
  const fill = SPANS[m]!,
    px = fb.pixels,
    flat = rgb15(a.r, a.g, a.b),
    dac = c.y - a.y;
  for (let y = y0; y < y1; y++) {
    const upper = y < b.y,
      s0 = upper ? a : b,
      s1 = upper ? b : c;
    edges(a, c, y - a.y, dac, s0, s1, y - s0.y, s1.y - s0.y, m);
    const len = span.xr - span.xl;
    if (len <= 0) continue;
    const x0 = span.xl < 0 ? 0 : span.xl,
      x1 = span.xr > W ? W : span.xr;
    if (x0 >= x1) continue;
    fb.filled += x1 - x0;
    fill(px, y * W, x0, x1, x0 - span.xl, len, (y & 3) << 2, flat, tex);
  }
}

// A texture from texels (color indexes) and a table of [r, g, b] for indexes 1, 2, ...
// Index 0 stays transparent; a color that would be 0 becomes 1 so it still draws.
function polyTexture(
  w: number,
  h: number,
  texels: Uint8Array,
  colors: readonly (readonly number[])[],
): PolyTexture {
  const shift = 31 - Math.clz32(w);
  if (w < 1 || 1 << shift !== w || h < 1 || (h & (h - 1)) !== 0)
    throw new RangeError(`texture ${w}x${h}: sides must be powers of two`);
  if (texels.length !== w * h) throw new RangeError(`texture ${w}x${h}: ${texels.length} texels`);
  if (colors.length > 15) throw new RangeError(`texture: ${colors.length} colors, at most 15`);
  const clut = new Uint16Array(16);
  colors.forEach(([r = 0, g = 0, b = 0], i) => (clut[i + 1] = rgb15(r, g, b) || 1));
  return { w, h, shift, texels, clut };
}

export { PolyVertex, PolyTexture, PolyMode, triangle, polyTexture, DITHER };
