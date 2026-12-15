// One line of texels across the picture: where it goes, and the loops that draw it. A quad
// is many of these (see QuadRaster).
import { SpriteBuffer } from './SpriteBuffer.js';
import { QuadDraw } from './QuadTypes.js';

// Each channel's top four bits: halving two colors so masked never carries between them.
const HALVES = 0x7bde;

// The line being drawn. Steps and shades are in 16.16.
const line = {
  x: 0,
  y: 0,
  // Pixels after the first, and steps along the shorter axis.
  n: 0,
  minor: 0,
  // One step along the longer and the shorter axis.
  majorX: 0,
  majorY: 0,
  minorX: 0,
  minorY: 0,
  // Where a diagonal step's extra pixel is, from the pixel before the step.
  extraX: 0,
  extraY: 0,
  // Leaves the extra pixel out.
  thin: false,
  // The texture row's first texel, and texels per pixel.
  row: 0,
  du: 0,
  // The shades at the line's start and their steps, when it is shaded.
  shaded: false,
  shade: new Int32Array(3),
  dShade: new Int32Array(3),
};

// Draws `line` with the texel words in `texels`.
type LineFill = (fb: SpriteBuffer, texels: Uint16Array, o: QuadDraw) => void;

// A line all in view, copied.
const fillReplace: LineFill = (fb, texels) => {
  const px = fb.pixels,
    W = fb.width,
    { n, minor, row, du } = line;
  const major = line.majorY * W + line.majorX,
    diagonal = major + line.minorY * W + line.minorX,
    extra = line.extraY * W + line.extraX;
  let p = line.y * W + line.x,
    e = n >> 1,
    u = 0;
  for (let k = 0; ; k++) {
    const c = texels[row + (u >> 16)]!;
    if (c) px[p] = c;
    if (k === n) return;
    e -= minor;
    if (e < 0) {
      e += n;
      if (c) px[p + extra] = c;
      p += diagonal;
    } else p += major;
    u += du;
  }
};

// A line all in view, mixed with what is below.
const fillBlend: LineFill = (fb, texels) => {
  const px = fb.pixels,
    W = fb.width,
    { n, minor, row, du } = line;
  const major = line.majorY * W + line.majorX,
    diagonal = major + line.minorY * W + line.minorX,
    extra = line.extraY * W + line.extraX;
  let p = line.y * W + line.x,
    e = n >> 1,
    u = 0;
  for (let k = 0; ; k++) {
    const c = texels[row + (u >> 16)]!;
    if (c) px[p] = mix(c, px[p]!);
    if (k === n) return;
    e -= minor;
    if (e < 0) {
      e += n;
      if (c) px[p + extra] = mix(c, px[p + extra]!);
      p += diagonal;
    } else p += major;
    u += du;
  }
};

// A line all in view with gouraud, copied.
const fillGouraud: LineFill = (fb, texels) => {
  const px = fb.pixels,
    W = fb.width,
    { n, minor, row, du, shade, dShade } = line;
  const major = line.majorY * W + line.majorX,
    diagonal = major + line.minorY * W + line.minorX,
    extra = line.extraY * W + line.extraX;
  const dr = dShade[0]!,
    dg = dShade[1]!,
    db = dShade[2]!;
  let p = line.y * W + line.x,
    e = n >> 1,
    u = 0,
    r = shade[0]!,
    g = shade[1]!,
    b = shade[2]!;
  for (let k = 0; ; k++) {
    let c = texels[row + (u >> 16)]!;
    if (c) px[p] = c = shaded(c, r, g, b);
    if (k === n) return;
    e -= minor;
    if (e < 0) {
      e += n;
      if (c) px[p + extra] = c;
      p += diagonal;
    } else p += major;
    u += du;
    r += dr;
    g += dg;
    b += db;
  }
};

// Any line, with every option, checked pixel by pixel against where the picture may be drawn.
const fillAny: LineFill = (fb, texels, o) => {
  const { n, minor, row, du, shade, dShade } = line,
    half = o.calc === 'half';
  let { x, y } = line,
    e = n >> 1,
    u = 0,
    r = shade[0]!,
    g = shade[1]!,
    b = shade[2]!;
  for (let k = 0; ; k++) {
    let c = texels[row + (u >> 16)]!;
    if (line.shaded) c = shaded(c, r, g, b);
    if (half) c = halved(c);
    if (c) plot(fb, x, y, c, o);
    if (k === n) return;
    e -= minor;
    if (e < 0) {
      e += n;
      if (c && !line.thin) plot(fb, x + line.extraX, y + line.extraY, c, o);
      x += line.minorX;
      y += line.minorY;
    }
    x += line.majorX;
    y += line.majorY;
    u += du;
    r += dShade[0]!;
    g += dShade[1]!;
    b += dShade[2]!;
  }
};

function plot(fb: SpriteBuffer, x: number, y: number, c: number, o: QuadDraw): void {
  if (x < fb.cx0 || x >= fb.cx1 || y < fb.cy0 || y >= fb.cy1) return;
  const { hole } = fb;
  if (hole && x >= hole.x0 && x < hole.x1 && y >= hole.y0 && y < hole.y1) return;
  if (o.mesh && (x + y) & 1) return;
  const p = y * fb.width + x,
    below = fb.pixels[p]!;
  fb.pixels[p] = o.calc === 'shadow' ? halved(below) : o.calc === 'blend' ? mix(c, below) : c;
}

// The average of two colors; c alone when either is not a color.
function mix(c: number, below: number): number {
  return c & below & 0x8000 ? 0x8000 | (((c & HALVES) >> 1) + ((below & HALVES) >> 1)) : c;
}

// A color at half brightness; anything else as it is.
const halved = (c: number) => (c & 0x8000 ? 0x8000 | ((c & HALVES) >> 1) : c);

// A color with a shade in 16.16 added to each channel; anything else as it is.
function shaded(c: number, r: number, g: number, b: number): number {
  if (!(c & 0x8000)) return c;
  const x = (c & 31) + (r >> 16) - 16,
    y = ((c >> 5) & 31) + (g >> 16) - 16,
    z = ((c >> 10) & 31) + (b >> 16) - 16;
  return (
    0x8000 |
    (x < 0 ? 0 : x > 31 ? 31 : x) |
    ((y < 0 ? 0 : y > 31 ? 31 : y) << 5) |
    ((z < 0 ? 0 : z > 31 ? 31 : z) << 10)
  );
}

// Aims `line` from (x0, y0) to (x1, y1).
function aim(x0: number, y0: number, x1: number, y1: number, w: number): void {
  const dx = Math.abs(x1 - x0),
    dy = Math.abs(y1 - y0),
    sx = x1 < x0 ? -1 : 1,
    sy = y1 < y0 ? -1 : 1,
    wide = dx >= dy;
  line.x = x0;
  line.y = y0;
  line.n = wide ? dx : dy;
  line.minor = wide ? dy : dx;
  line.majorX = wide ? sx : 0;
  line.majorY = wide ? 0 : sy;
  line.minorX = wide ? 0 : sx;
  line.minorY = wide ? sy : 0;
  const across = sx === sy;
  line.extraX = across ? 0 : sx;
  line.extraY = across ? sy : 0;
  line.du = Math.trunc((w * 65536) / (line.n + 1));
}

export { line, aim, fillReplace, fillBlend, fillGouraud, fillAny, LineFill };
