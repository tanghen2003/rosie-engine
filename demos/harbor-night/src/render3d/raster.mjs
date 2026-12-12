// @ts-check
// A software rasterizer in the 32-bit console style, on a BGR555 framebuffer. Grown from
// the Phase 0 spike (spikes/poly-phase0/raster.mjs), split into one span loop per mode.
// - Integer vertex coordinates; edges and attributes stepped with integer division, so
//   results are exact and identical everywhere.
// - Textures are affine (no perspective correction): UVs interpolate in screen space,
//   which is what makes the textures swim.
// - Gouraud colors are 8 bits per channel, dithered with a 4x4 ordered matrix down to 5.
// - No Z-buffer: an ordering table decides the drawing order.

const DITHER = [-4, 0, -3, 1, 2, -2, 3, -1, -3, 1, -4, 0, 3, -1, 2, -2];

/** @typedef {{ x: number, y: number, r: number, g: number, b: number, u: number, v: number }} Vertex */
/** @typedef {{ w: number, h: number, shift: number, texels: Uint8Array, clut: Uint16Array }} Texture */

const rgb15 = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) =>
  (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10);
const clamp5 = (/** @type {number} */ v) => (v < 0 ? 0 : v > 31 ? 31 : v);

class Framebuffer {
  /** @param {number} width @param {number} height */
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.pixels = new Uint16Array(width * height);
    this.triangles = 0;
    this.filled = 0;
  }
  /** @param {number} color BGR555 */
  clear(color) {
    this.pixels.fill(color);
    this.triangles = 0;
    this.filled = 0;
  }
  // RGBA for a canvas.
  toRgba(out = new Uint8ClampedArray(this.width * this.height * 4)) {
    const p = this.pixels;
    for (let i = 0; i < p.length; i++) {
      const c = p[i],
        o = i * 4,
        r = c & 31,
        g = (c >> 5) & 31,
        b = (c >> 10) & 31;
      out[o] = (r << 3) | (r >> 2);
      out[o + 1] = (g << 3) | (g >> 2);
      out[o + 2] = (b << 3) | (b >> 2);
      out[o + 3] = 255;
    }
    return out;
  }
}

// One row of a triangle: the span ends and the attributes at both ends.
const span = { xl: 0, xr: 0, lr: 0, lg: 0, lb: 0, lu: 0, lv: 0, rr: 0, rg: 0, rb: 0, ru: 0, rv: 0 };

// Attributes at row offset t on the edge p→q of height d.
const at = (
  /** @type {number} */ p,
  /** @type {number} */ q,
  /** @type {number} */ t,
  /** @type {number} */ d,
) => p + Math.trunc(((q - p) * t) / d);

/** Fills `span` for one row: long edge a→c, short edge s0→s1. */
function edges(/** @type {Vertex} */ a, /** @type {Vertex} */ c, ta, dac, s0, s1, ts, ds, m) {
  const s = span;
  let xl = at(a.x, c.x, ta, dac),
    xr = at(s0.x, s1.x, ts, ds);
  let lr = 0,
    lg = 0,
    lb = 0,
    lu = 0,
    lv = 0,
    rr = 0,
    rg = 0,
    rb = 0,
    ru = 0,
    rv = 0;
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
    [xl, xr, lr, rr, lg, rg, lb, rb, lu, ru, lv, rv] = [
      xr,
      xl,
      rr,
      lr,
      rg,
      lg,
      rb,
      lb,
      ru,
      lu,
      rv,
      lv,
    ];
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

// Span loops, one per mode. Arguments: pixels, row start, x0, x1, skip (x0 - xl), length,
// the dither row, the flat color and the texture.
function spanFlat(px, row, x0, x1, _skip, _len, _drow, flat) {
  px.fill(flat, row + x0, row + x1);
}

function spanGouraud(px, row, x0, x1, skip, len, drow) {
  const s = span;
  const dr = Math.trunc(((s.rr - s.lr) << 16) / len),
    dg = Math.trunc(((s.rg - s.lg) << 16) / len),
    db = Math.trunc(((s.rb - s.lb) << 16) / len);
  let r = (s.lr << 16) + dr * skip,
    g = (s.lg << 16) + dg * skip,
    b = (s.lb << 16) + db * skip;
  for (let x = x0; x < x1; x++) {
    const d = DITHER[drow | (x & 3)];
    px[row + x] =
      clamp5(((r >> 16) + d) >> 3) |
      (clamp5(((g >> 16) + d) >> 3) << 5) |
      (clamp5(((b >> 16) + d) >> 3) << 10);
    r += dr;
    g += dg;
    b += db;
  }
}

function spanTexture(px, row, x0, x1, skip, len, _drow, _flat, tex) {
  const s = span,
    { texels, clut, shift } = tex,
    tw = tex.w - 1,
    th = tex.h - 1;
  const du = Math.trunc(((s.ru - s.lu) << 16) / len),
    dv = Math.trunc(((s.rv - s.lv) << 16) / len);
  let u = (s.lu << 16) + du * skip,
    v = (s.lv << 16) + dv * skip;
  for (let x = x0; x < x1; x++) {
    const t = texels[(((v >> 16) & th) << shift) | ((u >> 16) & tw)];
    if (t) px[row + x] = clut[t];
    u += du;
    v += dv;
  }
}

// Texel times the gouraud color / 128 (128 = unchanged, up to 255 = twice as bright).
function spanTextureShaded(px, row, x0, x1, skip, len, drow, _flat, tex) {
  const s = span,
    { texels, clut, shift } = tex,
    tw = tex.w - 1,
    th = tex.h - 1;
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
    const t = texels[(((v >> 16) & th) << shift) | ((u >> 16) & tw)];
    if (t) {
      const col = clut[t],
        d = DITHER[drow | (x & 3)] >> 2;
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
}

// Half the flat color over half of what is there (the 32-bit era's B/2 + F/2 mode).
function spanBlend(px, row, x0, x1, _skip, _len, _drow, flat) {
  const f = (flat >> 1) & 0x3def;
  for (let i = row + x0; i < row + x1; i++) px[i] = ((px[i] >> 1) & 0x3def) + f;
}

// The flat color added to what is there, each channel stopping at full (B + F).
function spanAdd(px, row, x0, x1, _skip, _len, _drow, flat) {
  const fr = flat & 31,
    fg = (flat >> 5) & 31,
    fb = (flat >> 10) & 31;
  for (let i = row + x0; i < row + x1; i++) {
    const c = px[i],
      r = (c & 31) + fr,
      g = ((c >> 5) & 31) + fg,
      b = ((c >> 10) & 31) + fb;
    px[i] = (r > 31 ? 31 : r) | ((g > 31 ? 31 : g) << 5) | ((b > 31 ? 31 : b) << 10);
  }
}

const MODES = { flat: 0, gouraud: 1, texture: 2, 'texture-shaded': 3, blend: 4, add: 5 };
const SPANS = [spanFlat, spanGouraud, spanTexture, spanTextureShaded, spanBlend, spanAdd];

/**
 * Draws one triangle. mode: 'flat' (color of a), 'gouraud' (dithered), 'texture' (affine,
 * index 0 transparent, w and h powers of two), 'texture-shaded' (texel times color / 128),
 * 'blend' (half the color of a over half the picture), 'add' (the color of a added).
 * @param {Framebuffer} fb @param {keyof typeof MODES} mode
 * @param {Vertex} a @param {Vertex} b @param {Vertex} c @param {Texture} [tex]
 */
function triangle(fb, mode, a, b, c, tex) {
  if (a.y > b.y) [a, b] = [b, a];
  if (b.y > c.y) [b, c] = [c, b];
  if (a.y > b.y) [a, b] = [b, a];
  const W = fb.width,
    y0 = Math.max(a.y, 0),
    y1 = Math.min(c.y, fb.height);
  if (y0 >= y1 || a.y === c.y) return;
  fb.triangles++;
  const m = MODES[mode],
    fill = SPANS[m],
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

export { Framebuffer, triangle, rgb15, DITHER };
