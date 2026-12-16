// The picture quads are drawn into: 16-bit pixels, 0 where nothing was drawn, else a
// BGR555 color (red lowest) with bit 15 set, or a palette code without it (see QuadTypes).

const DRAWN = 0x8000;

// A drawn color from 8-bit channels (the low 3 bits of each are dropped).
const quadColor = (r: number, g: number, b: number): number =>
  DRAWN | ((r & 255) >> 3) | (((g & 255) >> 3) << 5) | (((b & 255) >> 3) << 10);

class SpriteBuffer {
  readonly pixels: Uint16Array;
  // The clip rectangle (x0, y0 inclusive, x1, y1 exclusive): drawing stops at its edges.
  cx0 = 0;
  cy0 = 0;
  cx1: number;
  cy1: number;
  // A rectangle where nothing is drawn, the same way, or null.
  hole: { x0: number; y0: number; x1: number; y1: number } | null = null;

  // Pixels visited by drawing, with those visited twice, transparent or cut off: what the
  // chip's time goes by. Lines wholly out of the clip rectangle are not visited.
  visited = 0;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1)
      throw new RangeError(`sprite buffer size ${width}x${height}`);
    this.pixels = new Uint16Array(width * height);
    this.cx1 = width;
    this.cy1 = height;
  }

  // Limits drawing to a w x h rectangle at (x, y), within the picture.
  setClip(x: number, y: number, w: number, h: number): void {
    if (![x, y, w, h].every(Number.isInteger) || w < 0 || h < 0)
      throw new RangeError(`clip ${w}x${h} at ${x},${y}`);
    this.cx0 = Math.max(0, x);
    this.cy0 = Math.max(0, y);
    this.cx1 = Math.min(this.width, x + w);
    this.cy1 = Math.min(this.height, y + h);
  }

  resetClip(): void {
    this.setClip(0, 0, this.width, this.height);
  }

  // Empties the whole picture, whatever the clip rectangle.
  clear(): void {
    this.pixels.fill(0);
  }

  // Keeps drawing out of a w x h rectangle at (x, y), until resetHole.
  setHole(x: number, y: number, w: number, h: number): void {
    if (![x, y, w, h].every(Number.isInteger) || w < 0 || h < 0)
      throw new RangeError(`hole ${w}x${h} at ${x},${y}`);
    this.hole = { x0: x, y0: y, x1: x + w, y1: y + h };
  }

  resetHole(): void {
    this.hole = null;
  }

  // The picture's colors as RGBA; empty pixels and palette codes are transparent. Writes
  // into `out` when given.
  toRgba(out = new Uint8ClampedArray(this.pixels.length * 4)): Uint8ClampedArray {
    if (out.length !== this.pixels.length * 4) throw new RangeError(`RGBA size ${out.length}`);
    for (let i = 0, o = 0; i < this.pixels.length; i++, o += 4) {
      const c = this.pixels[i]!,
        r = c & 31,
        g = (c >> 5) & 31,
        b = (c >> 10) & 31;
      out[o] = (r << 3) | (r >> 2);
      out[o + 1] = (g << 3) | (g >> 2);
      out[o + 2] = (b << 3) | (b >> 2);
      out[o + 3] = c & DRAWN ? 255 : 0;
    }
    return out;
  }
}

export { SpriteBuffer, quadColor };
