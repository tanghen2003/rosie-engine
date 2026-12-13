// A picture of 15-bit colors (BGR555: 5 bits each of red, green and blue, red lowest), the
// color depth of the 32-bit consoles' frame buffers. Counts what was drawn into it since
// the last clear, and converts to RGBA for a canvas.

// A BGR555 color from 8-bit channels (the low 3 bits of each are dropped).
const rgb15 = (r: number, g: number, b: number): number =>
  (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10);

class Framebuffer15 {
  readonly pixels: Uint16Array;
  // Triangles drawn and pixels filled since the last clear.
  triangles = 0;
  filled = 0;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1)
      throw new RangeError(`framebuffer size ${width}x${height}`);
    this.pixels = new Uint16Array(width * height);
  }

  // Fills the picture with one BGR555 color and resets the counts.
  clear(color: number): void {
    this.pixels.fill(color);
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

  // Fills a w x h rectangle with one color, clipped to the picture: bars and panels over
  // the 3D picture.
  rect(x: number, y: number, w: number, h: number, color: number): void {
    const x0 = Math.max(0, x),
      x1 = Math.min(this.width, x + w);
    if (x0 >= x1) return;
    for (let yy = Math.max(0, y); yy < Math.min(this.height, y + h); yy++)
      this.pixels.fill(color, yy * this.width + x0, yy * this.width + x1);
  }

  // Halves every pixel's brightness: behind text on a paused picture.
  dim(): void {
    const p = this.pixels;
    for (let i = 0; i < p.length; i++) p[i] = (p[i]! >> 1) & 0x3def;
  }
}

export { Framebuffer15, rgb15 };
