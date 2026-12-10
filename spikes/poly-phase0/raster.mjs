// Phase 0 spike: a software rasterizer in the PS1 style, on a BGR555 framebuffer.
// - Integer vertex coordinates; edges and attributes stepped with integer division, so
//   results are exact and identical everywhere.
// - Textures are affine (no perspective correction): UVs interpolate in screen space,
//   which is what makes PS1 textures swim.
// - Gouraud colors are 8 bits per channel, dithered with a 4x4 ordered matrix down to 5.
// - No Z-buffer: an ordering table decides the drawing order.
const DITHER = [-4, 0, -3, 1, 2, -2, 3, -1, -3, 1, -4, 0, 3, -1, 2, -2];

class Framebuffer {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.pixels = new Uint16Array(width * height);
    this.triangles = 0;
    this.filled = 0;
  }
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
        o = i * 4;
      out[o] = ((c & 31) << 3) | ((c & 31) >> 2);
      out[o + 1] = (((c >> 5) & 31) << 3) | (((c >> 5) & 31) >> 2);
      out[o + 2] = (((c >> 10) & 31) << 3) | (((c >> 10) & 31) >> 2);
      out[o + 3] = 255;
    }
    return out;
  }
}

// Vertex: { x, y, r, g, b, u, v } (integers).
// mode: 'flat' (color of a), 'gouraud' (dithered), 'texture' (affine; tex = { w, h,
// texels: Uint8Array of CLUT indices, clut: Uint16Array }, index 0 transparent; w and h
// powers of two), 'texture-shaded' (texel times the gouraud color / 128, as on the PS1).
// Each mode has its own span loop with plain locals: this spike measures speed.
const MODES = { flat: 0, gouraud: 1, texture: 2, 'texture-shaded': 3 };
function triangle(fb, mode, a, b, c, tex) {
  if (a.y > b.y) [a, b] = [b, a];
  if (b.y > c.y) [b, c] = [c, b];
  if (a.y > b.y) [a, b] = [b, a];
  const y0 = Math.max(a.y, 0),
    y1 = Math.min(c.y, fb.height);
  if (y0 >= y1 || a.y === c.y) return;
  fb.triangles++;
  const m = MODES[mode];
  const W = fb.width,
    px = fb.pixels;
  const flat = (a.r >> 3) | ((a.g >> 3) << 5) | ((a.b >> 3) << 10);
  const tw = tex ? tex.w - 1 : 0,
    th = tex ? tex.h - 1 : 0,
    tshift = tex ? Math.log2(tex.w) | 0 : 0;
  const texels = tex?.texels,
    clut = tex?.clut;
  const dac = c.y - a.y;
  for (let y = y0; y < y1; y++) {
    const upper = y < b.y;
    const s0 = upper ? a : b,
      s1 = upper ? b : c;
    const ds = s1.y - s0.y;
    const ta = y - a.y,
      ts = y - s0.y;
    // Integer division: exact on every machine.
    let xl = a.x + Math.trunc(((c.x - a.x) * ta) / dac),
      xr = s0.x + Math.trunc(((s1.x - s0.x) * ts) / ds);
    let lr = 0, lg = 0, lb = 0, lu = 0, lv = 0, rr = 0, rg = 0, rb = 0, ru = 0, rv = 0;
    if (m === 1 || m === 3) {
      lr = a.r + Math.trunc(((c.r - a.r) * ta) / dac);
      lg = a.g + Math.trunc(((c.g - a.g) * ta) / dac);
      lb = a.b + Math.trunc(((c.b - a.b) * ta) / dac);
      rr = s0.r + Math.trunc(((s1.r - s0.r) * ts) / ds);
      rg = s0.g + Math.trunc(((s1.g - s0.g) * ts) / ds);
      rb = s0.b + Math.trunc(((s1.b - s0.b) * ts) / ds);
    }
    if (m >= 2) {
      lu = a.u + Math.trunc(((c.u - a.u) * ta) / dac);
      lv = a.v + Math.trunc(((c.v - a.v) * ta) / dac);
      ru = s0.u + Math.trunc(((s1.u - s0.u) * ts) / ds);
      rv = s0.v + Math.trunc(((s1.v - s0.v) * ts) / ds);
    }
    if (xl > xr) {
      let t = xl; xl = xr; xr = t;
      t = lr; lr = rr; rr = t;
      t = lg; lg = rg; rg = t;
      t = lb; lb = rb; rb = t;
      t = lu; lu = ru; ru = t;
      t = lv; lv = rv; rv = t;
    }
    const span = xr - xl;
    if (span <= 0) continue;
    const x0 = xl < 0 ? 0 : xl,
      x1 = xr > W ? W : xr;
    if (x0 >= x1) continue;
    const row = y * W;
    fb.filled += x1 - x0;
    if (m === 0) {
      px.fill(flat, row + x0, row + x1);
      continue;
    }
    const skip = x0 - xl;
    const drow = (y & 3) << 2;
    if (m === 1) {
      const dr = Math.trunc(((rr - lr) << 16) / span),
        dg = Math.trunc(((rg - lg) << 16) / span),
        db = Math.trunc(((rb - lb) << 16) / span);
      let r = (lr << 16) + dr * skip,
        g = (lg << 16) + dg * skip,
        bb = (lb << 16) + db * skip;
      for (let x = x0; x < x1; x++) {
        const d = DITHER[drow | (x & 3)];
        const cr = ((r >> 16) + d) >> 3,
          cg = ((g >> 16) + d) >> 3,
          cb = ((bb >> 16) + d) >> 3;
        px[row + x] =
          (cr < 0 ? 0 : cr > 31 ? 31 : cr) |
          ((cg < 0 ? 0 : cg > 31 ? 31 : cg) << 5) |
          ((cb < 0 ? 0 : cb > 31 ? 31 : cb) << 10);
        r += dr;
        g += dg;
        bb += db;
      }
      continue;
    }
    const du = Math.trunc(((ru - lu) << 16) / span),
      dv = Math.trunc(((rv - lv) << 16) / span);
    let u = (lu << 16) + du * skip,
      v = (lv << 16) + dv * skip;
    if (m === 2) {
      for (let x = x0; x < x1; x++) {
        const t = texels[(((v >> 16) & th) << tshift) | ((u >> 16) & tw)];
        if (t) px[row + x] = clut[t];
        u += du;
        v += dv;
      }
      continue;
    }
    const dr = Math.trunc(((rr - lr) << 16) / span),
      dg = Math.trunc(((rg - lg) << 16) / span),
      db = Math.trunc(((rb - lb) << 16) / span);
    let r = (lr << 16) + dr * skip,
      g = (lg << 16) + dg * skip,
      bb = (lb << 16) + db * skip;
    for (let x = x0; x < x1; x++) {
      const t = texels[(((v >> 16) & th) << tshift) | ((u >> 16) & tw)];
      if (t) {
        const col = clut[t];
        const d = DITHER[drow | (x & 3)] >> 2;
        const cr = (((col & 31) * (r >> 16)) >> 7) + d,
          cg = ((((col >> 5) & 31) * (g >> 16)) >> 7) + d,
          cb = ((((col >> 10) & 31) * (bb >> 16)) >> 7) + d;
        px[row + x] =
          (cr < 0 ? 0 : cr > 31 ? 31 : cr) |
          ((cg < 0 ? 0 : cg > 31 ? 31 : cg) << 5) |
          ((cb < 0 ? 0 : cb > 31 ? 31 : cb) << 10);
      }
      u += du;
      v += dv;
      r += dr;
      g += dg;
      bb += db;
    }
  }
}
const clamp5 = (v) => (v < 0 ? 0 : v > 31 ? 31 : v);

// Ordering table: primitives in buckets by Z; drawn from the far bucket to the near one,
// and within a bucket in the order they were added (deterministic).
class OrderingTable {
  constructor(buckets, zShift) {
    this.buckets = Array.from({ length: buckets }, () => []);
    this.zShift = zShift;
  }
  clear() {
    for (const b of this.buckets) b.length = 0;
  }
  add(z, prim) {
    const i = Math.min(this.buckets.length - 1, Math.max(0, z >> this.zShift));
    this.buckets[i].push(prim);
  }
  draw(fn) {
    for (let i = this.buckets.length - 1; i >= 0; i--) for (const p of this.buckets[i]) fn(p);
  }
}

export { Framebuffer, triangle, OrderingTable, DITHER };
