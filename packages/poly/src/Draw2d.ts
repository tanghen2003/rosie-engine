// 2D drawing straight into a Framebuffer15, for things over or between the 3D:
// - sprite: a textured rectangle at whole pixels, unscaled, as the 32-bit consoles drew
//   them (flips, a tint, or one flat color for shadows and hit flashes);
// - transformSprite: the same turned and scaled about a pivot, sampled nearest-texel (the
//   consoles drew these as two textured triangles);
// - line and polyline: one color or blended between two, dithered; a strip draws each
//   joint once;
// - quad2d: a four-cornered shape in any triangle mode, split the default or hardware way.
// All stop at the framebuffer's clip rectangle and can be semi-transparent.
import { fixedCos, fixedSin } from '@rosie-engine/core';
import { Framebuffer15, rgb15 } from './Framebuffer15.js';
import { PolyMode, PolyTexture, PolyVertex, SemiMode } from './PolyTypes.js';
import { triangle } from './PolyRaster.js';
import { DITHER, NO_DITHER, SEMI_CODES as SEMI, blend15 } from './PolySpans.js';
import { FILL_SEMI, FILL_TEXTURE } from './PolyLimits.js';

type Color = readonly number[];
const clamp5 = (v: number) => (v < 0 ? 0 : v > 31 ? 31 : v);

type SpriteOptions = {
  u?: number; // the part of the texture to draw (default all of it)
  v?: number;
  w?: number;
  h?: number;
  flipX?: boolean;
  flipY?: boolean;
  color?: Color; // texel times color / 128 (default: as they are)
  fill?: number; // draws every texel as this BGR555 color instead (a silhouette)
  semi?: SemiMode; // mixes the texels with bit 15 into the picture (with fill: every texel)
};

// The color a texel is drawn in: filled, tinted or as it is; bit 15 marks it to be mixed.
function ink(c: number, m: Color | undefined, fill: number | undefined): number {
  if (fill !== undefined) return (fill & 0x7fff) | 0x8000;
  if (!m) return c;
  return (
    (c & 0x8000) |
    clamp5(((c & 31) * m[0]!) >> 7) |
    (clamp5((((c >> 5) & 31) * m[1]!) >> 7) << 5) |
    (clamp5((((c >> 10) & 31) * m[2]!) >> 7) << 10)
  );
}

// Writes color c at pixel i, mixed with mode k when it is marked semi-transparent.
function put(fb: Framebuffer15, i: number, c: number, k: number): void {
  fb.pixels[i] = k && c & 0x8000 ? blend15(fb.pixels[i]!, c, k) : c & 0x7fff;
}

// The texel range n texels from `start` read along one side of a texture `size` wide:
// sprites wrap their coordinates within the texture (on the hardware too, at 8 bits), so
// the range never leaves it.
function wrapped(start: number, n: number, size: number): [number, number] {
  if (n >= size) return [0, size - 1];
  const a = start & (size - 1);
  return a + n - 1 < size ? [a, a + n - 1] : [0, size - 1];
}

// Records a textured rectangle for the hardware check.
function meterSprite(
  fb: Framebuffer15,
  tex: PolyTexture,
  x: number,
  y: number,
  u: number,
  v: number,
  w: number,
  h: number,
  k: number,
): boolean {
  const m = fb.meter!;
  if (!m.sprite(x, y, w, h, FILL_TEXTURE | (k ? FILL_SEMI : 0), fb.clippedArea(x, y, w, h)))
    return false;
  const [u0, u1] = wrapped(u, w, tex.w),
    [v0, v1] = wrapped(v, h, tex.h);
  m.texture(tex, u0, v0, u1, v1, x, y);
  return true;
}

function semiMode(semi: SemiMode | undefined): number {
  const k = semi ? SEMI[semi] : 0;
  if (k === undefined) throw new RangeError(`semi mode ${String(semi)}`);
  return k;
}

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
    k = semiMode(o.semi);
  if (fb.gpu) tex = fb.gpu.texture(tex);
  const { texels, clut, shift, ox = 0, oy = 0 } = tex,
    tw = tex.w - 1,
    th = tex.h - 1,
    m = o.color,
    fill = o.fill;
  if (fb.meter && !meterSprite(fb, tex, x, y, u0, v0, w, h, k)) return;
  fb.gpu?.area(x, y, x + w, y + h);
  for (let yy = Math.max(fb.cy0, y); yy < Math.min(fb.cy1, y + h); yy++) {
    const tv = v0 + (o.flipY ? h - 1 - (yy - y) : yy - y),
      row = ((oy + (tv & th)) << shift) | ox,
      line = yy * fb.width,
      xa = Math.max(fb.cx0, x),
      xb = Math.min(fb.cx1, x + w);
    let holes = 0;
    for (let xx = xa; xx < xb; xx++) {
      const tu = u0 + (o.flipX ? w - 1 - (xx - x) : xx - x);
      const c = clut[texels[row + (tu & tw)]!]!;
      if (c) put(fb, line + xx, ink(c, m, fill), k);
      else holes++;
    }
    // A row with no transparent texel, drawn opaque, replaces what was there.
    if (fb.meter && !holes && !k && xa < xb) fb.meter.cover(line + xa, line + xb);
  }
}

type TransformOptions = Omit<SpriteOptions, 'flipX' | 'flipY'> & {
  angle?: number; // clockwise on the picture, in ANGLE_UNITS (4096 a turn)
  scaleX?: number; // 4.12 (4096 is 1.0); negative flips
  scaleY?: number;
  pivotX?: number; // the texel (within the part drawn) placed at (x, y); default its center
  pivotY?: number;
};

// Draws part of a texture turned and scaled, with its pivot at (x, y).
function transformSprite(
  fb: Framebuffer15,
  tex: PolyTexture,
  x: number,
  y: number,
  o: TransformOptions = {},
): void {
  const w = o.w ?? tex.w,
    h = o.h ?? tex.h,
    sx = o.scaleX ?? 4096,
    sy = o.scaleY ?? 4096,
    px = o.pivotX ?? w / 2,
    py = o.pivotY ?? h / 2;
  if (!sx || !sy) return;
  const c = fixedCos(o.angle ?? 0),
    s = fixedSin(o.angle ?? 0);
  // Texel steps (16.16) per pixel right and per pixel down.
  const ux = Math.trunc((c * 4096) / sx),
    vx = Math.trunc((-s * 4096) / sy),
    uy = Math.trunc((s * 4096) / sx),
    vy = Math.trunc((c * 4096) / sy);
  // The picture-space box around the turned corners.
  const xs: number[] = [],
    ys: number[] = [];
  for (const [tu, tv] of [
    [-px, -py],
    [w - px, -py],
    [-px, h - py],
    [w - px, h - py],
  ]) {
    const ex = (tu! * sx) / 4096,
      ey = (tv! * sy) / 4096;
    xs.push(x + (ex * c - ey * s) / 65536);
    ys.push(y + (ex * s + ey * c) / 65536);
  }
  const x0 = Math.max(fb.cx0, Math.floor(Math.min(...xs))),
    x1 = Math.min(fb.cx1, Math.ceil(Math.max(...xs))),
    y1 = Math.min(fb.cy1, Math.ceil(Math.max(...ys)));
  const steps = [ux, vx, uy, vy] as const,
    k = semiMode(o.semi);
  if (fb.meter && !meterTransform(fb, tex, o, w, h, xs, ys, k)) return;
  if (fb.gpu) {
    tex = fb.gpu.texture(tex);
    fb.gpu.area(x0, Math.floor(Math.min(...ys)), x1, y1);
  }
  for (let yy = Math.max(fb.cy0, Math.floor(Math.min(...ys))); yy < y1; yy++) {
    // The texel under the center of pixel (x0, yy), in 16.16 from the part's corner.
    const dx = x0 - x,
      dy = yy - y;
    const u = Math.trunc(px * 65536) + dx * ux + dy * uy + ((ux + uy) >> 1),
      v = Math.trunc(py * 65536) + dx * vx + dy * vy + ((vx + vy) >> 1);
    transformRow(fb, tex, o, w, h, yy, x0, x1, u, v, steps, k);
  }
}

// Records a turned sprite for the hardware check: two triangles' worth, filling about its
// own area (w x h times the scales, at most its box on the picture).
function meterTransform(
  fb: Framebuffer15,
  tex: PolyTexture,
  o: TransformOptions,
  w: number,
  h: number,
  xs: readonly number[],
  ys: readonly number[],
  k: number,
): boolean {
  const m = fb.meter!,
    x = Math.floor(Math.min(...xs)),
    y = Math.floor(Math.min(...ys)),
    bw = Math.ceil(Math.max(...xs)) - x,
    bh = Math.ceil(Math.max(...ys)) - y;
  const area = Math.trunc(
    (w * h * Math.abs(((o.scaleX ?? 4096) * (o.scaleY ?? 4096)) / 4096)) / 4096,
  );
  const box = fb.clippedArea(x, y, bw, bh);
  // Two triangles, both counted; both must fit the budget.
  const first = m.allow();
  if (
    !m.sprite(x, y, bw, bh, FILL_TEXTURE | (k ? FILL_SEMI : 0), first ? Math.min(area, box) : 0) ||
    !first
  )
    return false;
  const [u0, u1] = wrapped(o.u ?? 0, w, tex.w),
    [v0, v1] = wrapped(o.v ?? 0, h, tex.h);
  m.texture(tex, u0, v0, u1, v1, x, y);
  return true;
}

// One row of a transformed sprite: pixels x0 .. x1 - 1, starting at texel (u, v) in 16.16.
function transformRow(
  fb: Framebuffer15,
  tex: PolyTexture,
  o: TransformOptions,
  w: number,
  h: number,
  yy: number,
  x0: number,
  x1: number,
  u: number,
  v: number,
  [ux, vx]: readonly [number, number, number, number],
  k: number,
): void {
  const { texels, clut, shift, ox = 0, oy = 0 } = tex,
    tw = tex.w - 1,
    th = tex.h - 1,
    u0 = o.u ?? 0,
    v0 = o.v ?? 0,
    line = yy * fb.width;
  for (let xx = x0; xx < x1; xx++, u += ux, v += vx) {
    const iu = u >> 16,
      iv = v >> 16;
    if (iu < 0 || iv < 0 || iu >= w || iv >= h) continue;
    const c = clut[texels[((oy + ((v0 + iv) & th)) << shift) + ox + ((u0 + iu) & tw)]!]!;
    if (c) put(fb, line + xx, ink(c, o.color, o.fill), k);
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
  segment(fb, x0, y0, x1, y1, a, b, semiMode(semi), 0);
}

// A line strip through points: one line per pair of neighbours, each joint drawn once (so
// a semi-transparent strip does not mix twice where lines meet). colors is one [r, g, b]
// for the whole strip or one per point, blended along each line.
function polyline(
  fb: Framebuffer15,
  points: readonly (readonly number[])[],
  colors: Color | readonly Color[],
  semi?: SemiMode,
): void {
  const k = semiMode(semi),
    each = Array.isArray(colors[0]);
  if (each && colors.length !== points.length)
    throw new RangeError(`polyline: ${colors.length} colors for ${points.length} points`);
  const at = (i: number) => (each ? (colors as readonly Color[])[i]! : (colors as Color));
  for (let i = 0; i + 1 < points.length; i++) {
    const [x0 = 0, y0 = 0] = points[i]!,
      [x1 = 0, y1 = 0] = points[i + 1]!;
    segment(fb, x0, y0, x1, y1, at(i), at(i + 1), k, i ? 1 : 0);
  }
}

// One line's pixels from step `from` (0, or 1 to leave out a joint already drawn) to its
// far end; one primitive for the hardware check.
function segment(
  fb: Framebuffer15,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  a: Color,
  b: Color,
  k: number,
  from: number,
): void {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  const plain = a === b || (a[0] === b[0] && a[1] === b[1] && a[2] === b[2]);
  const flat = rgb15(a[0]!, a[1]!, a[2]!),
    dt = fb.dither ? DITHER : NO_DITHER;
  const m = fb.meter,
    lx = Math.min(x0, x1),
    ly = Math.min(y0, y1);
  if (
    m &&
    !m.sprite(lx, ly, Math.abs(x1 - x0) + 1, Math.abs(y1 - y0) + 1, k ? FILL_SEMI : 0, n + 1 - from)
  )
    return;
  fb.gpu?.area(lx, ly, Math.max(x0, x1) + 1, Math.max(y0, y1) + 1);
  for (let i = from; i <= n; i++) {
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

// A four-cornered shape on the picture, corners in order round it, drawn as two triangles
// in any triangle mode: 'fan' (0-1-2, 0-2-3, the default) or 'hardware' (0-1-3, 1-3-2, the
// era's GPU's split).
function quad2d(
  fb: Framebuffer15,
  corners: readonly PolyVertex[],
  mode: PolyMode,
  tex?: PolyTexture,
  semi?: SemiMode,
  split: 'fan' | 'hardware' = 'fan',
): void {
  if (corners.length !== 4) throw new RangeError(`quad2d: ${corners.length} corners`);
  const [a, b, c, d] = corners as [PolyVertex, PolyVertex, PolyVertex, PolyVertex];
  if (split === 'hardware') {
    triangle(fb, mode, a, b, d, tex, semi);
    triangle(fb, mode, b, d, c, tex, semi);
  } else {
    triangle(fb, mode, a, b, c, tex, semi);
    triangle(fb, mode, a, c, d, tex, semi);
  }
}

export { sprite, transformSprite, line, polyline, quad2d, SpriteOptions, TransformOptions };
