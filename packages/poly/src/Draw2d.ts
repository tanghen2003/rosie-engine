// 2D drawing straight into a Framebuffer15, for things over or between the 3D: sprites
// (textured rectangles at whole pixels, unscaled, as the 32-bit consoles drew them) and
// lines (one color or blended between two, dithered). Both stop at the framebuffer's clip
// rectangle and can be semi-transparent.
import { Framebuffer15, rgb15 } from './Framebuffer15.js';
import { PolyTexture, SemiMode } from './PolyTypes.js';
import { DITHER, NO_DITHER, blend15 } from './PolySpans.js';

type Color = readonly number[];
const SEMI: Record<SemiMode, number> = { blend: 1, add: 2, subtract: 3, quarter: 4 };
const clamp5 = (v: number) => (v < 0 ? 0 : v > 31 ? 31 : v);

type SpriteOptions = {
  u?: number; // the part of the texture to draw (default all of it)
  v?: number;
  w?: number;
  h?: number;
  flipX?: boolean;
  flipY?: boolean;
  color?: Color; // texel times color / 128 (default: as they are)
  semi?: SemiMode; // mixes the texels with bit 15 into the picture
};

// Draws a texture's texels with the top-left corner at (x, y).
function sprite(
  fb: Framebuffer15,
  tex: PolyTexture,
  x: number,
  y: number,
  o: SpriteOptions = {},
): void {
  const w = o.w ?? tex.w,
    h = o.h ?? tex.h,
    u0 = o.u ?? 0,
    v0 = o.v ?? 0,
    k = o.semi ? SEMI[o.semi] : 0;
  if (k === undefined) throw new RangeError(`semi mode ${String(o.semi)}`);
  const { texels, clut, shift, ox = 0, oy = 0 } = tex,
    tw = tex.w - 1,
    th = tex.h - 1,
    m = o.color;
  for (let yy = Math.max(fb.cy0, y); yy < Math.min(fb.cy1, y + h); yy++) {
    const tv = v0 + (o.flipY ? h - 1 - (yy - y) : yy - y),
      row = ((oy + (tv & th)) << shift) | ox,
      line = yy * fb.width;
    for (let xx = Math.max(fb.cx0, x); xx < Math.min(fb.cx1, x + w); xx++) {
      const tu = u0 + (o.flipX ? w - 1 - (xx - x) : xx - x);
      let c = clut[texels[row + (tu & tw)]!]!;
      if (!c) continue;
      if (m)
        c =
          (c & 0x8000) |
          clamp5(((c & 31) * m[0]!) >> 7) |
          (clamp5((((c >> 5) & 31) * m[1]!) >> 7) << 5) |
          (clamp5((((c >> 10) & 31) * m[2]!) >> 7) << 10);
      fb.pixels[line + xx] = k && c & 0x8000 ? blend15(fb.pixels[line + xx]!, c, k) : c & 0x7fff;
    }
  }
}

// A line from (x0, y0) to (x1, y1), both ends drawn, in color a or blended from a to b
// (8-bit [r, g, b], dithered like gouraud faces).
function line(
  fb: Framebuffer15,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  a: Color,
  b: Color = a,
  semi?: SemiMode,
): void {
  const k = semi ? SEMI[semi] : 0;
  if (k === undefined) throw new RangeError(`semi mode ${String(semi)}`);
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  const plain = a === b || (a[0] === b[0] && a[1] === b[1] && a[2] === b[2]);
  const flat = rgb15(a[0]!, a[1]!, a[2]!),
    dt = fb.dither ? DITHER : NO_DITHER;
  for (let i = 0; i <= n; i++) {
    const x = n ? x0 + Math.round(((x1 - x0) * i) / n) : x0,
      y = n ? y0 + Math.round(((y1 - y0) * i) / n) : y0;
    if (x < fb.cx0 || y < fb.cy0 || x >= fb.cx1 || y >= fb.cy1) continue;
    let c = flat;
    if (!plain) {
      const d = dt[((y & 3) << 2) | (x & 3)]!,
        ch = (j: number) => clamp5((a[j]! + Math.trunc(((b[j]! - a[j]!) * i) / n) + d) >> 3);
      c = ch(0) | (ch(1) << 5) | (ch(2) << 10);
    }
    const p = y * fb.width + x;
    fb.pixels[p] = k ? blend15(fb.pixels[p]!, c, k) : c;
  }
}

export { sprite, line, SpriteOptions };
