// Phase 0 spike for docs/PLAN-render2d.md: an immediate-mode 2D software renderer.
//
// - `present` adds draw commands every frame; `render()` sorts them by layer (stable, so
//   equal layers keep their order), draws them and forgets them. No picture state is kept
//   between frames, so nothing needs a snapshot.
// - Every input is an integer: positions in pixels, angles in ANGLE_UNITS (4096 per
//   turn), scale in 8.8 (256 = 1x), alpha 0..16. All maths is integer (rotation uses
//   fixedSin / fixedCos and 16.16 steps), so the picture is the same on every engine.
// - Pixels are packed RGBA in a Uint32Array (r | g << 8 | b << 16 | a << 24), so on a
//   little-endian machine (all browsers' targets) the bytes are canvas ImageData order.
// - Style rules, each 'off' | 'check' | 'enforce':
//     spritesPerLine: images per scanline (tilemaps do not count). check counts lines over
//       the limit; enforce does not draw an image's rows on lines already full.
//     palette: enforce maps every output pixel to the nearest palette color (a 15-bit
//       lookup table); check is left to the asset build in the real design.
import { fixedSin, fixedCos } from '@rosie-engine/core';

const rgba = (r, g, b, a = 255) => (r | (g << 8) | (b << 16) | (a << 24)) >>> 0;

class Image2d {
  constructor(width, height, pixels = new Uint32Array(width * height)) {
    this.width = width;
    this.height = height;
    this.pixels = pixels;
  }
  frame(sx, sy, w, h) {
    return { image: this, sx, sy, w, h };
  }
}

// a: 0..256 (256 = source only). Weights add up to 256, so each product stays below 2^32.
function blend(d, s, a) {
  const rb = ((((s & 0xff00ff) * a + (d & 0xff00ff) * (256 - a)) >>> 8) & 0xff00ff) >>> 0;
  const g = ((((s & 0xff00) * a + (d & 0xff00) * (256 - a)) >>> 8) & 0xff00) >>> 0;
  return rb | g | 0xff000000;
}
function tinted(t, tint) {
  const r = ((t & 255) * ((tint & 255) + 1)) >>> 8,
    g = (((t >>> 8) & 255) * (((tint >>> 8) & 255) + 1)) >>> 8,
    b = (((t >>> 16) & 255) * (((tint >>> 16) & 255) + 1)) >>> 8;
  return (r | (g << 8) | (b << 16) | (t & 0xff000000)) >>> 0;
}

function int(v, name) {
  if (!Number.isInteger(v)) throw new RangeError(`${name} ${v}: must be an integer`);
  return v;
}

// Nearest palette color for every 15-bit color (ties go to the lower index).
function paletteLut(colors) {
  const lut = new Uint32Array(32768);
  for (let key = 0; key < 32768; key++) {
    const r = ((key & 31) << 3) | ((key & 31) >> 2),
      g = (((key >> 5) & 31) << 3) | (((key >> 5) & 31) >> 2),
      b = (((key >> 10) & 31) << 3) | (((key >> 10) & 31) >> 2);
    let best = 0,
      bestD = Infinity;
    for (let i = 0; i < colors.length; i++) {
      const c = colors[i];
      const dr = (c & 255) - r,
        dg = ((c >>> 8) & 255) - g,
        db = ((c >>> 16) & 255) - b;
      const d = dr * dr + dg * dg + db * db;
      if (d < bestD) (bestD = d), (best = i);
    }
    lut[key] = (colors[best] | 0xff000000) >>> 0;
  }
  return lut;
}

class Stage {
  constructor(width, height, style = {}) {
    this.width = int(width, 'width');
    this.height = int(height, 'height');
    this.pixels = new Uint32Array(width * height);
    this.bytes = new Uint8ClampedArray(this.pixels.buffer);
    this.list = [];
    this.lineCount = new Uint16Array(height);
    this.background = rgba(0, 0, 0);
    this.setStyle(style);
    this.stats = { commands: 0, linesOver: 0, rowsDropped: 0 };
  }
  setStyle({ spritesPerLine = 0, spriteMode = 'off', palette = null, paletteMode = 'off' } = {}) {
    this.spritesPerLine = spritesPerLine;
    this.spriteMode = spritesPerLine ? spriteMode : 'off';
    this.paletteMode = palette ? paletteMode : 'off';
    if (palette && this.paletteMode === 'enforce') this.lut = paletteLut(palette);
  }
  clear(color) {
    this.background = color >>> 0;
  }
  image(frame, x, y, o = {}) {
    this.list.push({
      kind: 0,
      layer: o.layer | 0,
      seq: this.list.length,
      frame,
      x: int(x, 'x'),
      y: int(y, 'y'),
      flipX: !!o.flipX,
      flipY: !!o.flipY,
      angle: int(o.angle ?? 0, 'angle'),
      scale: int(o.scale ?? 256, 'scale'),
      alpha: int(o.alpha ?? 16, 'alpha'),
      tint: o.tint,
    });
  }
  // tileset: { image, size, columns, opaque }; map: { width, height, tiles: Uint16Array }
  // with 0 = empty and t = tileset tile t - 1. Wraps in both directions.
  tilemap(tileset, map, o = {}) {
    this.list.push({
      kind: 1,
      layer: o.layer | 0,
      seq: this.list.length,
      tileset,
      map,
      scrollX: int(o.scrollX ?? 0, 'scrollX'),
      scrollY: int(o.scrollY ?? 0, 'scrollY'),
    });
  }
  rect(x, y, w, h, color, o = {}) {
    this.list.push({ kind: 2, layer: o.layer | 0, seq: this.list.length, x: int(x, 'x'), y: int(y, 'y'), w, h, color: color >>> 0, alpha: o.alpha ?? 16 });
  }

  render() {
    const list = this.list;
    list.sort((a, b) => a.layer - b.layer || a.seq - b.seq);
    this.pixels.fill(this.background);
    this.lineCount.fill(0);
    this.stats.commands = list.length;
    this.stats.rowsDropped = 0;
    for (const c of list) {
      if (c.kind === 1) this.drawTilemap(c);
      else if (c.kind === 2) this.drawRect(c);
      else if (c.angle === 0 && c.scale === 256 && c.tint === undefined) this.drawPlain(c);
      else this.drawTransformed(c);
    }
    let over = 0;
    if (this.spriteMode !== 'off') for (let y = 0; y < this.height; y++) if (this.lineCount[y] > this.spritesPerLine) over++;
    this.stats.linesOver = over;
    if (this.paletteMode === 'enforce') {
      const p = this.pixels,
        lut = this.lut;
      for (let i = 0; i < p.length; i++) {
        const v = p[i];
        p[i] = lut[((v >>> 3) & 31) | ((v >>> 6) & 0x3e0) | ((v >>> 9) & 0x7c00)];
      }
    }
    list.length = 0;
    return this.bytes;
  }

  // Counts the image on line y; false when the line is full and the rule is enforced.
  claimLine(y) {
    const n = ++this.lineCount[y];
    if (n > this.spritesPerLine && this.spriteMode === 'enforce') {
      this.stats.rowsDropped++;
      return false;
    }
    return true;
  }

  drawPlain(c) {
    const f = c.frame,
      src = f.image.pixels,
      sw = f.image.width,
      dst = this.pixels,
      W = this.width;
    const x0 = Math.max(c.x, 0),
      x1 = Math.min(c.x + f.w, W),
      y0 = Math.max(c.y, 0),
      y1 = Math.min(c.y + f.h, this.height);
    if (x0 >= x1 || y0 >= y1) return;
    const a16 = c.alpha,
      counting = this.spriteMode !== 'off';
    const step = c.flipX ? -1 : 1;
    for (let y = y0; y < y1; y++) {
      if (counting && !this.claimLine(y)) continue;
      const ry = y - c.y;
      const sy = f.sy + (c.flipY ? f.h - 1 - ry : ry);
      let si = sy * sw + f.sx + (c.flipX ? f.w - 1 - (x0 - c.x) : x0 - c.x);
      let di = y * W + x0;
      for (let x = x0; x < x1; x++, si += step, di++) {
        const t = src[si],
          ta = t >>> 24;
        if (ta === 0) continue;
        if (ta === 255 && a16 === 16) dst[di] = t;
        else dst[di] = blend(dst[di], t, ((ta + (ta >> 7)) * a16) >> 4);
      }
    }
  }

  // Rotation and scale about the frame's centre, by inverse mapping each destination pixel
  // (16.16 source coordinates stepped per pixel), nearest texel.
  drawTransformed(c) {
    const f = c.frame,
      src = f.image.pixels,
      sw = f.image.width,
      dst = this.pixels,
      W = this.width,
      H = this.height;
    const w = f.w,
      h = f.h,
      s = c.scale;
    if (s <= 0) return;
    const cos = fixedCos(c.angle),
      sin = fixedSin(c.angle);
    const acos = Math.abs(cos),
      asin = Math.abs(sin);
    // Half extents of the turned, scaled frame, in pixels (rounded up, plus one).
    const ex = Math.ceil(((acos * w + asin * h) * s) / 33554432) + 1,
      ey = Math.ceil(((asin * w + acos * h) * s) / 33554432) + 1;
    const cxF = c.x * 65536 + w * 32768,
      cyF = c.y * 65536 + h * 32768;
    const cx = Math.floor(cxF / 65536),
      cy = Math.floor(cyF / 65536);
    const x0 = Math.max(cx - ex, 0),
      x1 = Math.min(cx + ex + 1, W),
      y0 = Math.max(cy - ey, 0),
      y1 = Math.min(cy + ey + 1, H);
    if (x0 >= x1 || y0 >= y1) return;
    const dux = Math.trunc((cos * 256) / s),
      dvx = Math.trunc((-sin * 256) / s);
    const ub = w * 32768,
      vb = h * 32768;
    const a16 = c.alpha,
      tint = c.tint,
      counting = this.spriteMode !== 'off';
    const rx0 = x0 * 65536 + 32768 - cxF;
    for (let y = y0; y < y1; y++) {
      const ry = y * 65536 + 32768 - cyF;
      let u = Math.trunc(((rx0 * cos + ry * sin) * 256) / (65536 * s)) + ub,
        v = Math.trunc(((ry * cos - rx0 * sin) * 256) / (65536 * s)) + vb;
      let claimed = !counting,
        di = y * W + x0;
      for (let x = x0; x < x1; x++, u += dux, v += dvx, di++) {
        const tx = u >> 16,
          ty = v >> 16;
        if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
        if (!claimed) {
          if (!this.claimLine(y)) break;
          claimed = true;
        }
        let t = src[(f.sy + (c.flipY ? h - 1 - ty : ty)) * sw + f.sx + (c.flipX ? w - 1 - tx : tx)];
        const ta = t >>> 24;
        if (ta === 0) continue;
        if (tint !== undefined) t = tinted(t, tint);
        if (ta === 255 && a16 === 16) dst[di] = t;
        else dst[di] = blend(dst[di], t, ((ta + (ta >> 7)) * a16) >> 4);
      }
    }
  }

  drawTilemap(c) {
    const { image, size, columns, opaque } = c.tileset;
    const src = image.pixels,
      sw = image.width,
      dst = this.pixels,
      W = this.width;
    const { width: mw, height: mh, tiles } = c.map;
    const pw = mw * size,
      ph = mh * size;
    for (let y = 0; y < this.height; y++) {
      const wy = (((y + c.scrollY) % ph) + ph) % ph;
      const row = ((wy / size) | 0) * mw,
        ty = wy % size;
      let x = 0,
        wx = (((c.scrollX % pw) + pw) % pw) | 0;
      while (x < W) {
        const tx = wx % size,
          run = Math.min(size - tx, W - x);
        const id = tiles[row + ((wx / size) | 0)];
        if (id) {
          const t = id - 1;
          let si = (((t / columns) | 0) * size + ty) * sw + (t % columns) * size + tx,
            di = y * W + x;
          if (opaque) for (let k = 0; k < run; k++) dst[di++] = src[si++];
          else
            for (let k = 0; k < run; k++, si++, di++) {
              const p = src[si];
              if (p >>> 24) dst[di] = p;
            }
        }
        x += run;
        wx += run;
        if (wx >= pw) wx -= pw;
      }
    }
  }

  drawRect(c) {
    const x0 = Math.max(c.x, 0),
      x1 = Math.min(c.x + c.w, this.width),
      y0 = Math.max(c.y, 0),
      y1 = Math.min(c.y + c.h, this.height);
    const dst = this.pixels,
      W = this.width,
      a = c.alpha * 16;
    for (let y = y0; y < y1; y++)
      for (let di = y * W + x0, e = y * W + x1; di < e; di++) dst[di] = a === 256 ? c.color : blend(dst[di], c.color, a);
  }
}

export { rgba, Image2d, Stage, paletteLut, blend };
