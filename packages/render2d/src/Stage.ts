// Stage: an immediate-mode 2D picture, drawn in software the same on every engine.
//
// A game's `present` starts each frame with `begin(background)` and then adds drawing
// commands; the host calls `render()` (RasterOutput) for the RGBA picture. Nothing is kept
// from one frame to the next, so a Stage needs no snapshot: ReplaySession's rewind and
// loadState, and RollbackSession, present again after going back. (GameHarness.rewindTo on
// its own does not present: present once yourself after it.)
//
//   present(state, events, stage) {
//     stage.begin(rgba(16, 20, 40));
//     stage.tilemap(tiles, state.map, { scrollX: state.camera });
//     for (const e of state.enemies) stage.image(enemyFrames[e.anim], e.x - state.camera, e.y);
//     stage.text(font, `SCORE ${state.score}`, 8, 8, { layer: 10 });
//   }
//
// Drawing order: by `layer` (smaller first), then in the order the commands were added.
// Every number is an integer, and all maths is integer (rotation uses fixedSin / fixedCos
// with 16.16 steps), so the same commands give the same bytes everywhere: golden picture
// tests can compare hashes.
//
// Options:
//   image   flipX, flipY; alpha 0..16 (16 = opaque, times the pixel's own alpha); tint
//           (RGBA: each channel scales the image's, 255 = unchanged); angle in ANGLE_UNITS
//           (4096 per turn, clockwise) and scale in 8.8 (256 = 1x, 1..4096), both about the
//           frame's centre; nearest-texel sampling.
//   tilemap scrollX, scrollY (wrapping); tile numbers past the tileset draw nothing.
//   rect, line  alpha 0..16; the color's own alpha is ignored.
//   text    as image (no angle or scale).
// `clip(x, y, w, h)` limits the commands added after it; `clip()` resets it.
import { fixedCos, fixedSin, RasterOutput } from '@rosie-engine/core';
import { ImageFrame, Tileset, TileMap, checkInt } from './Image2d.js';
import { BitmapFont } from './BitmapFont.js';

const STAGE_MAX_WIDTH = 1280;
const STAGE_MAX_HEIGHT = 720;
const COORD_LIMIT = 1 << 20;
const LAYER_LIMIT = 1 << 16;

type LayerOption = { layer?: number };
type ImageOptions = LayerOption & {
  flipX?: boolean;
  flipY?: boolean;
  alpha?: number;
  tint?: number;
  angle?: number;
  scale?: number;
};
type TextOptions = LayerOption & { alpha?: number; tint?: number };
type ShapeOptions = LayerOption & { alpha?: number };
type TilemapOptions = LayerOption & { scrollX?: number; scrollY?: number };

type Clip = { x0: number; y0: number; x1: number; y1: number };
type Common = { layer: number; seq: number; clip: Clip };
type ImageCommand = Common & {
  kind: 'image';
  frame: ImageFrame;
  x: number;
  y: number;
  flipX: boolean;
  flipY: boolean;
  alpha: number;
  tint: number | undefined;
  angle: number;
  scale: number;
};
type TilemapCommand = Common & {
  kind: 'tilemap';
  tileset: Tileset;
  map: TileMap;
  scrollX: number;
  scrollY: number;
};
type RectCommand = Common & {
  kind: 'rect';
  x: number;
  y: number;
  w: number;
  h: number;
  color: number;
  alpha: number;
};
type LineCommand = Common & {
  kind: 'line';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  color: number;
  alpha: number;
};
type Command = ImageCommand | TilemapCommand | RectCommand | LineCommand;

// d over s with weight a (0..256 = source only). The weights add up to 256, so each product
// stays below 2^32.
function blend(d: number, s: number, a: number): number {
  const rb = ((((s & 0xff00ff) * a + (d & 0xff00ff) * (256 - a)) >>> 8) & 0xff00ff) >>> 0;
  const g = ((((s & 0xff00) * a + (d & 0xff00) * (256 - a)) >>> 8) & 0xff00) >>> 0;
  return (rb | g | 0xff000000) >>> 0;
}

// Each channel of t scaled by the tint's (255 = unchanged); t's alpha is kept.
function tinted(t: number, tint: number): number {
  const r = ((t & 255) * ((tint & 255) + 1)) >>> 8,
    g = (((t >>> 8) & 255) * (((tint >>> 8) & 255) + 1)) >>> 8,
    b = (((t >>> 16) & 255) * (((tint >>> 16) & 255) + 1)) >>> 8;
  return (r | (g << 8) | (b << 16) | (t & 0xff000000)) >>> 0;
}

const coord = (v: number, name: string) => checkInt(v, name, -COORD_LIMIT, COORD_LIMIT);
const color = (v: number) => checkInt(v, 'color', 0, 0xffffffff);
const alpha16 = (v: number | undefined) => checkInt(v ?? 16, 'alpha', 0, 16);

class Stage implements RasterOutput {
  private readonly pixels: Uint32Array;
  private readonly bytes: Uint8ClampedArray;
  private list: Command[] = [];
  private background = 0xff000000;
  private clipRect: Clip;
  private open = false;
  private dirty = true;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    checkInt(width, 'stage width', 1, STAGE_MAX_WIDTH);
    checkInt(height, 'stage height', 1, STAGE_MAX_HEIGHT);
    this.pixels = new Uint32Array(width * height).fill(this.background);
    this.bytes = new Uint8ClampedArray(this.pixels.buffer);
    this.clipRect = { x0: 0, y0: 0, x1: width, y1: height };
  }

  // Commands added since begin().
  get commands(): number {
    return this.list.length;
  }

  // Starts a frame: forgets the previous frame's commands and resets the clip. The
  // background fills the picture before any command (opaque; its alpha is ignored).
  begin(background = 0xff000000): void {
    this.background = (color(background) | 0xff000000) >>> 0;
    this.list = [];
    this.clipRect = { x0: 0, y0: 0, x1: this.width, y1: this.height };
    this.open = true;
    this.dirty = true;
  }

  // Limits the commands added after it to (x, y, w, h), inside the picture; no arguments
  // reset it to the whole picture.
  clip(x?: number, y?: number, w?: number, h?: number): void {
    this.check();
    if (x === undefined) {
      this.clipRect = { x0: 0, y0: 0, x1: this.width, y1: this.height };
      return;
    }
    coord(x, 'clip x');
    coord(y ?? NaN, 'clip y');
    checkInt(w ?? NaN, 'clip width', 0, COORD_LIMIT);
    checkInt(h ?? NaN, 'clip height', 0, COORD_LIMIT);
    this.clipRect = {
      x0: Math.max(x, 0),
      y0: Math.max(y!, 0),
      x1: Math.max(Math.min(x + w!, this.width), 0),
      y1: Math.max(Math.min(y! + h!, this.height), 0),
    };
  }

  image(frame: ImageFrame, x: number, y: number, o: ImageOptions = {}): void {
    this.add({
      kind: 'image',
      ...this.common(o),
      frame,
      x: coord(x, 'x'),
      y: coord(y, 'y'),
      flipX: !!o.flipX,
      flipY: !!o.flipY,
      alpha: alpha16(o.alpha),
      tint: o.tint === undefined ? undefined : color(o.tint),
      angle: checkInt(o.angle ?? 0, 'angle', -COORD_LIMIT, COORD_LIMIT),
      scale: checkInt(o.scale ?? 256, 'scale', 1, 4096),
    });
  }

  tilemap(tileset: Tileset, map: TileMap, o: TilemapOptions = {}): void {
    this.add({
      kind: 'tilemap',
      ...this.common(o),
      tileset,
      map,
      scrollX: coord(o.scrollX ?? 0, 'scrollX'),
      scrollY: coord(o.scrollY ?? 0, 'scrollY'),
    });
  }

  rect(x: number, y: number, w: number, h: number, c: number, o: ShapeOptions = {}): void {
    this.add({
      kind: 'rect',
      ...this.common(o),
      x: coord(x, 'x'),
      y: coord(y, 'y'),
      w: checkInt(w, 'width', 0, COORD_LIMIT),
      h: checkInt(h, 'height', 0, COORD_LIMIT),
      color: color(c),
      alpha: alpha16(o.alpha),
    });
  }

  // From (x0, y0) to (x1, y1), both ends included.
  line(x0: number, y0: number, x1: number, y1: number, c: number, o: ShapeOptions = {}): void {
    this.add({
      kind: 'line',
      ...this.common(o),
      x0: coord(x0, 'x0'),
      y0: coord(y0, 'y0'),
      x1: coord(x1, 'x1'),
      y1: coord(y1, 'y1'),
      color: color(c),
      alpha: alpha16(o.alpha),
    });
  }

  // Draws `text` with its top-left at (x, y); returns the width of its widest line.
  text(font: BitmapFont, text: string, x: number, y: number, o: TextOptions = {}): number {
    this.check();
    coord(x, 'x');
    coord(y, 'y');
    let cx = x,
      cy = y,
      widest = 0;
    for (const ch of text) {
      if (ch === '\n') {
        widest = Math.max(widest, cx - x);
        cx = x;
        cy += font.lineHeight;
        continue;
      }
      const g = font.glyph(ch);
      if (g) this.image(g, cx, cy, { layer: o.layer, alpha: o.alpha, tint: o.tint });
      cx += font.advance;
    }
    return Math.max(widest, cx - x);
  }

  // The picture as RGBA bytes. Draws the commands added since begin() once; later calls
  // without new commands return the same picture.
  render(): Uint8ClampedArray {
    if (!this.dirty) return this.bytes;
    this.dirty = false;
    this.open = false;
    this.list.sort((a, b) => a.layer - b.layer || a.seq - b.seq);
    this.pixels.fill(this.background);
    for (const c of this.list) {
      if (c.clip.x0 >= c.clip.x1 || c.clip.y0 >= c.clip.y1) continue;
      if (c.kind === 'image') {
        if (c.angle === 0 && c.scale === 256) this.drawPlain(c);
        else this.drawTransformed(c);
      } else if (c.kind === 'tilemap') this.drawTilemap(c);
      else if (c.kind === 'rect') this.drawRect(c);
      else this.drawLine(c);
    }
    return this.bytes;
  }

  private check(): void {
    if (!this.open) throw new Error('call begin() at the start of each frame before drawing');
  }
  private common(o: LayerOption): Common {
    this.check();
    return {
      layer: checkInt(o.layer ?? 0, 'layer', -LAYER_LIMIT, LAYER_LIMIT),
      seq: this.list.length,
      clip: this.clipRect,
    };
  }
  private add(c: Command): void {
    this.list.push(c);
    this.dirty = true;
  }

  private drawPlain(c: ImageCommand): void {
    const f = c.frame,
      src = f.image.pixels,
      sw = f.image.width,
      dst = this.pixels,
      W = this.width,
      clip = c.clip;
    const x0 = Math.max(c.x, clip.x0),
      x1 = Math.min(c.x + f.w, clip.x1),
      y0 = Math.max(c.y, clip.y0),
      y1 = Math.min(c.y + f.h, clip.y1);
    if (x0 >= x1 || y0 >= y1) return;
    const a16 = c.alpha,
      tint = c.tint,
      step = c.flipX ? -1 : 1;
    for (let y = y0; y < y1; y++) {
      const ry = y - c.y;
      const sy = f.sy + (c.flipY ? f.h - 1 - ry : ry);
      let si = sy * sw + f.sx + (c.flipX ? f.w - 1 - (x0 - c.x) : x0 - c.x);
      let di = y * W + x0;
      for (let x = x0; x < x1; x++, si += step, di++) {
        let t = src[si]!;
        const ta = t >>> 24;
        if (ta === 0) continue;
        if (tint !== undefined) t = tinted(t, tint);
        if (ta === 255 && a16 === 16) dst[di] = t;
        else dst[di] = blend(dst[di]!, t, ((ta + (ta >> 7)) * a16) >> 4);
      }
    }
  }

  // Rotation and scale about the frame's centre: each destination pixel is mapped back to
  // the frame (16.16 coordinates, stepped per pixel) and takes the nearest texel.
  private drawTransformed(c: ImageCommand): void {
    const f = c.frame,
      src = f.image.pixels,
      sw = f.image.width,
      dst = this.pixels,
      W = this.width,
      clip = c.clip;
    const w = f.w,
      h = f.h,
      s = c.scale;
    const cos = fixedCos(c.angle),
      sin = fixedSin(c.angle);
    const acos = Math.abs(cos),
      asin = Math.abs(sin);
    // Half extents of the turned, scaled frame in pixels, rounded up, plus one.
    const ex = Math.ceil(((acos * w + asin * h) * s) / 33554432) + 1,
      ey = Math.ceil(((asin * w + acos * h) * s) / 33554432) + 1;
    const cxF = c.x * 65536 + w * 32768,
      cyF = c.y * 65536 + h * 32768;
    const cx = Math.floor(cxF / 65536),
      cy = Math.floor(cyF / 65536);
    const x0 = Math.max(cx - ex, clip.x0),
      x1 = Math.min(cx + ex + 1, clip.x1),
      y0 = Math.max(cy - ey, clip.y0),
      y1 = Math.min(cy + ey + 1, clip.y1);
    if (x0 >= x1 || y0 >= y1) return;
    // Source step per destination pixel (16.16). Products stay below 2^53, so the doubles
    // hold exact integers and every engine computes the same values.
    const dux = Math.trunc((cos * 256) / s),
      dvx = Math.trunc((-sin * 256) / s);
    const ub = w * 32768,
      vb = h * 32768,
      div = 256 * s;
    const a16 = c.alpha,
      tint = c.tint;
    const rx0 = x0 * 65536 + 32768 - cxF;
    for (let y = y0; y < y1; y++) {
      const ry = y * 65536 + 32768 - cyF;
      let u = Math.trunc((rx0 * cos + ry * sin) / div) + ub,
        v = Math.trunc((ry * cos - rx0 * sin) / div) + vb;
      let di = y * W + x0;
      for (let x = x0; x < x1; x++, u += dux, v += dvx, di++) {
        const tx = u >> 16,
          ty = v >> 16;
        if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
        let t =
          src[(f.sy + (c.flipY ? h - 1 - ty : ty)) * sw + f.sx + (c.flipX ? w - 1 - tx : tx)]!;
        const ta = t >>> 24;
        if (ta === 0) continue;
        if (tint !== undefined) t = tinted(t, tint);
        if (ta === 255 && a16 === 16) dst[di] = t;
        else dst[di] = blend(dst[di]!, t, ((ta + (ta >> 7)) * a16) >> 4);
      }
    }
  }

  private drawTilemap(c: TilemapCommand): void {
    const { image, size, columns, count, opaque } = c.tileset;
    const src = image.pixels,
      sw = image.width,
      dst = this.pixels,
      W = this.width,
      clip = c.clip;
    const { width: mw, height: mh, tiles } = c.map;
    const pw = mw * size,
      ph = mh * size;
    for (let y = clip.y0; y < clip.y1; y++) {
      const wy = (((y + c.scrollY) % ph) + ph) % ph;
      const row = Math.floor(wy / size) * mw,
        ty = wy % size;
      let x = clip.x0,
        wx = ((((clip.x0 + c.scrollX) % pw) + pw) % pw) | 0;
      while (x < clip.x1) {
        const tx = wx % size,
          run = Math.min(size - tx, clip.x1 - x);
        const id = tiles[row + Math.floor(wx / size)]!;
        if (id && id <= count) {
          const t = id - 1;
          let si = (Math.floor(t / columns) * size + ty) * sw + (t % columns) * size + tx,
            di = y * W + x;
          if (opaque) for (let k = 0; k < run; k++) dst[di++] = src[si++]!;
          else
            for (let k = 0; k < run; k++, si++, di++) {
              const p = src[si]!,
                pa = p >>> 24;
              if (pa === 255) dst[di] = p;
              else if (pa) dst[di] = blend(dst[di]!, p, pa + (pa >> 7));
            }
        }
        x += run;
        wx += run;
        if (wx >= pw) wx -= pw;
      }
    }
  }

  private drawRect(c: RectCommand): void {
    const clip = c.clip,
      dst = this.pixels,
      W = this.width;
    const x0 = Math.max(c.x, clip.x0),
      x1 = Math.min(c.x + c.w, clip.x1),
      y0 = Math.max(c.y, clip.y0),
      y1 = Math.min(c.y + c.h, clip.y1);
    if (x0 >= x1 || y0 >= y1 || c.alpha === 0) return;
    const solid = (c.color | 0xff000000) >>> 0,
      a = c.alpha * 16;
    for (let y = y0; y < y1; y++)
      if (a === 256) dst.fill(solid, y * W + x0, y * W + x1);
      else
        for (let di = y * W + x0, e = y * W + x1; di < e; di++) dst[di] = blend(dst[di]!, solid, a);
  }

  // Bresenham: integer steps, both ends included.
  private drawLine(c: LineCommand): void {
    if (c.alpha === 0) return;
    const clip = c.clip,
      dst = this.pixels,
      W = this.width;
    const solid = (c.color | 0xff000000) >>> 0,
      a = c.alpha * 16;
    let x = c.x0,
      y = c.y0;
    const dx = Math.abs(c.x1 - x),
      dy = -Math.abs(c.y1 - y),
      sx = x < c.x1 ? 1 : -1,
      sy = y < c.y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      if (x >= clip.x0 && x < clip.x1 && y >= clip.y0 && y < clip.y1) {
        const di = y * W + x;
        dst[di] = a === 256 ? solid : blend(dst[di]!, solid, a);
      }
      if (x === c.x1 && y === c.y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
  }
}

export {
  Stage,
  ImageOptions,
  TextOptions,
  ShapeOptions,
  TilemapOptions,
  STAGE_MAX_WIDTH,
  STAGE_MAX_HEIGHT,
};
