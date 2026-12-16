// A software triangle rasterizer in the style of the 32-bit consoles, drawing into a
// Framebuffer15:
// - integer vertex coordinates; edges and attributes are stepped with integer division,
//   so the result is exact and the same everywhere;
// - textures are affine (no perspective correction): coordinates interpolate in screen
//   space, which is what makes textures swim on large slanted faces;
// - textures have 16 or 256 colors in a table, or 15-bit colors of their own; color 0 is
//   transparent and texels with bit 15 set are the semi-transparent ones;
// - gouraud colors are 8 bits per channel, dithered with a 4x4 ordered matrix down to 5
//   (unless the framebuffer's `dither` is off);
// - four ways to mix into the picture: B/2 + F/2, B + F, B - F and B + F/4.
// Drawing stops at the framebuffer's clip rectangle. There is no depth buffer: the caller
// decides the order (see OrderingTable).
import { Framebuffer15, rgb15 } from './Framebuffer15.js';
import { PolyMode, PolyTexture, PolyVertex, SemiMode } from './PolyTypes.js';
import * as S from './PolySpans.js';
import type { PolyMeter } from './HardwareCheck.js';
import { FILL_SEMI, FILL_TEXTURE } from './PolyLimits.js';

// Per mode: the span loop, what it interpolates, whether it needs a texture, and the
// semi-transparency of the one-color modes.
const MODES: Record<PolyMode, [S.SpanFill, number, boolean, number]> = {
  flat: [S.spanFlat, 0, false, 0],
  gouraud: [S.spanGouraud, S.NEED_COLOR, false, 0],
  texture: [S.spanTexture, S.NEED_UV, true, 0],
  'texture-shaded': [S.spanTextureShaded, S.NEED_COLOR | S.NEED_UV, true, 0],
  'texture-fog': [S.spanTextureFog, S.NEED_COLOR | S.NEED_UV | S.NEED_FOG, true, 0],
  blend: [S.spanSemi, 0, false, 1],
  add: [S.spanSemi, 0, false, 2],
  subtract: [S.spanSemi, 0, false, 3],
  quarter: [S.spanSemi, 0, false, 4],
};

// Draws one triangle; corners in any order. The texture modes need a texture. `semi`
// makes the gouraud and texture modes semi-transparent (textured ones only where a texel
// has bit 15); 'flat' with `semi` is the matching one-color mode.
function triangle(
  fb: Framebuffer15,
  mode: PolyMode,
  a: PolyVertex,
  b: PolyVertex,
  c: PolyVertex,
  tex?: PolyTexture,
  semi?: SemiMode,
): void {
  const entry = MODES[mode];
  if (entry === undefined) throw new RangeError(`poly mode ${String(mode)}`);
  if (entry[2] && !tex) throw new RangeError(`poly mode ${mode} needs a texture`);
  let k = entry[3];
  if (semi) {
    if (S.SEMI_CODES[semi] === undefined) throw new RangeError(`semi mode ${String(semi)}`);
    if (!k) k = S.SEMI_CODES[semi];
  }
  const fill = mode === 'flat' && k ? S.spanSemi : entry[0];
  const m = fb.meter;
  if (m) {
    const t = meterTriangle(m, mode, a, b, c, entry[2] ? tex : undefined);
    if (!t) return;
    [a, b, c] = t as [PolyVertex, PolyVertex, PolyVertex];
  }
  if (a.y > b.y) [a, b] = [b, a];
  if (b.y > c.y) [b, c] = [c, b];
  if (a.y > b.y) [a, b] = [b, a];
  const g = fb.gpu;
  if (g) {
    if (tex) tex = g.texture(tex);
    g.area(Math.min(a.x, b.x, c.x), a.y, Math.max(a.x, b.x, c.x), c.y);
  }
  const { width: W, cx0, cy0, cx1, cy1 } = fb;
  const y0 = Math.max(a.y, cy0),
    y1 = Math.min(c.y, cy1);
  if (y0 >= y1 || a.y === c.y) return;
  fb.triangles++;
  const px = fb.pixels,
    flat = rgb15(a.r, a.g, a.b),
    dac = c.y - a.y,
    dt = fb.dither ? S.DITHER : S.NO_DITHER,
    need = entry[1];
  let n = 0;
  // Opaque untextured rows replace what was there (for the hardware check's keptPicture).
  const covers = m && !k && !entry[2];
  for (let y = y0; y < y1; y++) {
    const upper = y < b.y,
      s0 = upper ? a : b,
      s1 = upper ? b : c;
    S.edges(a, c, y - a.y, dac, s0, s1, y - s0.y, s1.y - s0.y, need);
    const sp = S.span,
      len = sp.xr - sp.xl;
    if (len <= 0) continue;
    const x0 = sp.xl < cx0 ? cx0 : sp.xl,
      x1 = sp.xr > cx1 ? cx1 : sp.xr;
    if (x0 >= x1) continue;
    n += x1 - x0;
    fill(px, y * W, x0, x1, x0 - sp.xl, len, dt, (y & 3) << 2, flat, tex, k);
    if (covers) m.cover(y * W + x0, y * W + x1);
  }
  fb.filled += n;
  if (m) m.fill((entry[2] ? FILL_TEXTURE : 0) | (k ? FILL_SEMI : 0), n);
}

// Records a triangle for the hardware check: its corners, its texture coordinates (up to
// the last texel drawn) and a fog color mixed into a texture, which the hardware could not
// do in one pass. The corners to draw (clamped if the check clamps them), or null when the
// check leaves the triangle out.
function meterTriangle(
  m: PolyMeter,
  mode: PolyMode,
  a: PolyVertex,
  b: PolyVertex,
  c: PolyVertex,
  tex: PolyTexture | undefined,
): PolyVertex[] | null {
  if (!m.allow()) return null;
  const out = m.corners(a, b, c);
  if (!out) return null;
  if (mode === 'texture-fog') m.extension('fog mixed into textures');
  if (!tex) return out;
  const u0 = Math.min(a.u, b.u, c.u),
    v0 = Math.min(a.v, b.v, c.v);
  const u1 = Math.max(u0, Math.max(a.u, b.u, c.u) - 1),
    v1 = Math.max(v0, Math.max(a.v, b.v, c.v) - 1);
  m.texture(tex, u0, v0, u1, v1, Math.min(a.x, b.x, c.x), Math.min(a.y, b.y, c.y));
  return out;
}

const log2 = (n: number) => 31 - Math.clz32(n);
const pow2 = (n: number) => Number.isInteger(n) && n >= 1 && (n & (n - 1)) === 0;
// The identity table that direct-color textures look their texels up in.
const IDENTITY = new Uint16Array(65536).map((_, i) => i);

type TextureOptions = {
  // Color indexes (1, 2, ...) whose texels are semi-transparent, or 'all'.
  semi?: readonly number[] | 'all';
};

// A texture from texels (color indexes) and a table of [r, g, b] for indexes 1, 2, ...:
// up to 15 colors make a 16-color texture, up to 255 a 256-color one. Index 0 stays
// transparent; a color that would be 0 becomes 1 so it still draws.
function polyTexture(
  w: number,
  h: number,
  texels: Uint8Array,
  colors: readonly (readonly number[])[],
  o: TextureOptions = {},
): PolyTexture {
  if (!pow2(w) || !pow2(h)) throw new RangeError(`texture ${w}x${h}: sides must be powers of two`);
  if (texels.length !== w * h) throw new RangeError(`texture ${w}x${h}: ${texels.length} texels`);
  if (colors.length > 255) throw new RangeError(`texture: ${colors.length} colors, at most 255`);
  const depth = colors.length > 15 ? 8 : 4;
  const clut = new Uint16Array(depth === 4 ? 16 : 256);
  colors.forEach(([r = 0, g = 0, b = 0], i) => (clut[i + 1] = rgb15(r, g, b) || 1));
  const semi = o.semi === 'all' ? colors.map((_, i) => i + 1) : (o.semi ?? []);
  for (const i of semi) {
    if (!Number.isInteger(i) || i < 1 || i > colors.length)
      throw new RangeError(`texture: no color ${i} to make semi-transparent`);
    clut[i] = clut[i]! | 0x8000;
  }
  if (texels.some((t) => t >= clut.length)) throw new RangeError('texture: a texel past its table');
  return { w, h, shift: log2(w), ox: 0, oy: 0, depth, texels, clut };
}

// A direct-color texture: texels are BGR555 colors (0 transparent, bit 15 semi-transparent).
function directTexture(w: number, h: number, texels: Uint16Array): PolyTexture {
  if (!pow2(w) || !pow2(h)) throw new RangeError(`texture ${w}x${h}: sides must be powers of two`);
  if (texels.length !== w * h) throw new RangeError(`texture ${w}x${h}: ${texels.length} texels`);
  return { w, h, shift: log2(w), ox: 0, oy: 0, depth: 15, texels, clut: IDENTITY };
}

// A window of w x h texels at (x, y) of a texture, sharing its texels and colors:
// coordinates repeat inside the window, so one atlas can hold several repeating surfaces.
function subTexture(tex: PolyTexture, x: number, y: number, w: number, h: number): PolyTexture {
  if (!pow2(w) || !pow2(h)) throw new RangeError(`window ${w}x${h}: sides must be powers of two`);
  const ax = (tex.ox ?? 0) + x,
    ay = (tex.oy ?? 0) + y;
  if (x < 0 || y < 0 || x + w > tex.w || y + h > tex.h || !Number.isInteger(ax + ay))
    throw new RangeError(`window ${w}x${h} at ${x},${y} is outside the ${tex.w}x${tex.h} texture`);
  return { ...tex, w, h, ox: ax, oy: ay };
}

// The direct-color table with every color marked semi-transparent, made on first use.
let semiIdentity: Uint16Array | null = null;

// The same texture with every color marked semi-transparent (sharing its texels): a
// textured 'add' or 'blend' material then mixes all of it, not only the marked texels.
// Its new color table has no place in video memory yet, so the copy has no `vram`.
function semiTexture(tex: PolyTexture): PolyTexture {
  const out = { ...tex };
  delete out.vram;
  if (tex.clut === IDENTITY) {
    semiIdentity ??= IDENTITY.map((c) => (c ? c | 0x8000 : 0));
    return { ...out, clut: semiIdentity };
  }
  return { ...out, clut: tex.clut.map((c) => (c ? c | 0x8000 : 0)) };
}

export { triangle, polyTexture, directTexture, subTexture, semiTexture, TextureOptions };
