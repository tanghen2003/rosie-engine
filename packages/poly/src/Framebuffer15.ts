// A picture of 15-bit colors (BGR555: 5 bits each of red, green and blue, red lowest), the
// color depth of the 32-bit consoles' frame buffers. Counts what was drawn into it since
// the last clear, and converts to RGBA for a canvas. While a HardwareCheck has a meter on
// it, the drawing functions record what they draw there.
import { FILL_SEMI } from './PolyLimits.js';
import { GpuHooks, SemiMode } from './PolyTypes.js';
import { blend15 } from './PolySpans.js';

const SEMI: Record<SemiMode, number> = { blend: 1, add: 2, subtract: 3, quarter: 4 };
import type { PolyMeter } from './HardwareCheck.js';

// A BGR555 color from 8-bit channels (the low 3 bits of each are dropped).
const rgb15 = (r: number, g: number, b: number): number =>
  (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10);

class Framebuffer15 {
  readonly pixels: Uint16Array;
  // Triangles drawn and pixels filled since the last clear (or resetCounts). A render into
  // a viewport does not clear, so the views of a split screen add up to the frame's counts.
  triangles = 0;
  filled = 0;
  // Gouraud and shaded colors are dithered down to 5 bits unless this is off.
  dither = true;
  // Set by HardwareCheck.begin, cleared by end: counts for the hardware check.
  meter: PolyMeter | null = null;
  // Set while a VirtualGpu draws into this picture; null for the direct path.
  gpu: GpuHooks | null = null;
  // The clip rectangle (x0, y0 inclusive, x1, y1 exclusive): drawing stops at its edges.
  cx0 = 0;
  cy0 = 0;
  cx1: number;
  cy1: number;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1)
      throw new RangeError(`framebuffer size ${width}x${height}`);
    this.pixels = new Uint16Array(width * height);
    this.cx1 = width;
    this.cy1 = height;
  }

  // Limits drawing to a w x h rectangle at (x, y), within the picture.
  setClip(x: number, y: number, w: number, h: number): void {
    this.cx0 = Math.max(0, x);
    this.cy0 = Math.max(0, y);
    this.cx1 = Math.max(this.cx0, Math.min(this.width, x + w));
    this.cy1 = Math.max(this.cy0, Math.min(this.height, y + h));
  }

  // The pixels of a w x h rectangle at (x, y) that lie inside the clip rectangle.
  clippedArea(x: number, y: number, w: number, h: number): number {
    const cw = Math.min(this.cx1, x + w) - Math.max(this.cx0, x),
      ch = Math.min(this.cy1, y + h) - Math.max(this.cy0, y);
    return cw > 0 && ch > 0 ? cw * ch : 0;
  }

  resetClip(): void {
    [this.cx0, this.cy0, this.cx1, this.cy1] = [0, 0, this.width, this.height];
  }

  // Fills the picture with one BGR555 color and resets the counts.
  clear(color: number): void {
    this.gpu?.fill(0, 0, this.width, this.height);
    this.pixels.fill(color);
    if (this.meter) {
      this.meter.allow(); // the first primitive of a frame: always within a budget
      this.meter.fill(0, this.pixels.length);
      this.meter.cover(0, this.pixels.length);
    }
    this.triangles = 0;
    this.filled = 0;
  }

  // Zeroes the counts without touching the picture: once a frame when only viewports are
  // drawn.
  resetCounts(): void {
    this.triangles = 0;
    this.filled = 0;
  }

  // RGBA bytes, row by row; each 5-bit channel spreads over 8 bits (31 becomes 255).
  toRgba(out = new Uint8ClampedArray(this.width * this.height * 4)): Uint8ClampedArray {
    const p = this.pixels;
    for (let i = 0; i < p.length; i++) {
      const c = p[i]!,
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

  // Fills a w x h rectangle with one color, clipped: bars and panels over the 3D picture.
  // With `semi`, the color is mixed into the picture instead (a tinted panel).
  rect(x: number, y: number, w: number, h: number, color: number, semi?: SemiMode): void {
    const k = semi === undefined ? 0 : SEMI[semi];
    if (k === undefined) throw new RangeError(`semi mode ${String(semi)}`);
    const x0 = Math.max(this.cx0, x),
      x1 = Math.min(this.cx1, x + w);
    if (this.meter && !this.meter.allow()) return;
    if (x0 >= x1) return;
    const y0 = Math.max(this.cy0, y),
      y1 = Math.min(this.cy1, y + h),
      p = this.pixels;
    this.gpu?.area(x0, y0, x1, y1);
    for (let yy = y0; yy < y1; yy++) {
      const r = yy * this.width;
      if (k) for (let i = r + x0; i < r + x1; i++) p[i] = blend15(p[i]!, color, k);
      else {
        p.fill(color, r + x0, r + x1);
        this.meter?.cover(r + x0, r + x1);
      }
    }
    if (this.meter && y1 > y0) this.meter.fill(k ? FILL_SEMI : 0, (x1 - x0) * (y1 - y0));
  }

  // Fills a w x h rectangle with one color the way the era's GPU fill did: the clip
  // rectangle does not apply, only the picture's edges. For clearing a part of the picture
  // that a viewport or clip leaves out.
  fill(x: number, y: number, w: number, h: number, color: number): void {
    const [cx0, cy0, cx1, cy1] = [this.cx0, this.cy0, this.cx1, this.cy1],
      g = this.gpu;
    g?.fill(x, y, x + w, y + h);
    this.gpu = null; // no mask stops a fill
    this.resetClip();
    this.rect(x, y, w, h, color);
    [this.cx0, this.cy0, this.cx1, this.cy1] = [cx0, cy0, cx1, cy1];
    this.gpu = g;
  }

  // Halves the brightness of a w x h rectangle (default the whole picture), clipped: behind
  // text on a paused picture, or under a dialog box.
  dim(x = 0, y = 0, w = this.width, h = this.height): void {
    const p = this.pixels,
      x0 = Math.max(this.cx0, x),
      x1 = Math.min(this.cx1, x + w),
      y0 = Math.max(this.cy0, y),
      y1 = Math.min(this.cy1, y + h);
    if (this.meter) {
      if (!this.meter.allow()) return;
      if (x1 > x0 && y1 > y0) this.meter.fill(FILL_SEMI, (x1 - x0) * (y1 - y0));
    }
    this.gpu?.area(x0, y0, x1, y1);
    for (let yy = y0; yy < y1; yy++)
      for (let i = yy * this.width + x0; i < yy * this.width + x1; i++)
        p[i] = (p[i]! >> 1) & 0x3def;
  }
}

export { Framebuffer15, rgb15 };
