// Draws a whole texture stretched over four corners, the way the consoles that drew with
// quads did: forward, from texels to pixels. There are no texture coordinates.
// - The corners are A (the texture's top left), B (top right), C (bottom right) and D
//   (bottom left), all drawn: a w x h texture is unscaled when B is w - 1 right of A and D
//   is h - 1 below it. Two corners in one place make a triangle.
// - Sides A-D and B-C are walked together, in as many steps as the longer one needs, and
//   each step draws one line of texels from the one to the other.
// - Where a line steps diagonally it draws one pixel more, always on the same side of the
//   line (to the right, going from A-D to B-C on an upright quad, below it), so neighboring
//   lines leave no holes. Lines therefore overlap, and a half-transparent quad that is not upright mixes
//   some pixels twice: the stippling these consoles were known for.
// - gouraud adds to the texture: a corner's channels are 0..31, 16 leaves the texel as it
//   is, and the sum stops at 0 and 31.
// - mesh draws only the pixels whose x + y is even.
// - blend averages with the pixel below if something was drawn there, else it replaces it.
// The hardware manuals do not say how the lines are stepped or where the extra pixel goes;
// those two are this module's own rules.
import { SpriteBuffer } from './SpriteBuffer.js';

// w x h texels, row by row: 0 is transparent, the rest are quadColor() values.
type QuadTexture = { w: number; h: number; texels: Uint16Array };

type QuadPoint = { x: number; y: number };

// What a corner adds to the texture: red, green and blue, 0..31 (16 adds nothing).
type QuadShade = readonly [r: number, g: number, b: number];

type QuadOptions = {
  blend?: boolean;
  mesh?: boolean;
  // One for each of A, B, C and D.
  gouraud?: readonly [QuadShade, QuadShade, QuadShade, QuadShade];
};

const COORD_MAX = 8191;
const HALF = 0x8000;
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
  // The texture row's first texel, and texels per pixel.
  row: 0,
  du: 0,
  // The shades at the line's start and their steps.
  shade: new Int32Array(3),
  dShade: new Int32Array(3),
};

type LineFill = (fb: SpriteBuffer, texels: Uint16Array, o: QuadOptions) => void;

// A line inside the clip rectangle, copied.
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

// A line inside the clip rectangle, mixed with what is below.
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

// A line inside the clip rectangle with gouraud, copied.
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

// Any line, with every option, checked against the clip rectangle pixel by pixel.
const fillAny: LineFill = (fb, texels, o) => {
  const { n, minor, row, du, shade, dShade } = line;
  let { x, y } = line,
    e = n >> 1,
    u = 0,
    r = shade[0]!,
    g = shade[1]!,
    b = shade[2]!;
  for (let k = 0; ; k++) {
    let c = texels[row + (u >> 16)]!;
    if (c && o.gouraud) c = shaded(c, r, g, b);
    if (c) plot(fb, x, y, c, o);
    if (k === n) return;
    e -= minor;
    if (e < 0) {
      e += n;
      if (c) plot(fb, x + line.extraX, y + line.extraY, c, o);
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

function plot(fb: SpriteBuffer, x: number, y: number, c: number, o: QuadOptions): void {
  if (x < fb.cx0 || x >= fb.cx1 || y < fb.cy0 || y >= fb.cy1) return;
  if (o.mesh && (x + y) & 1) return;
  const p = y * fb.width + x;
  fb.pixels[p] = o.blend ? mix(c, fb.pixels[p]!) : c;
}

// The average of two colors, or c alone over an empty pixel.
function mix(c: number, below: number): number {
  return below & 0x8000 ? 0x8000 | (((c & HALVES) >> 1) + ((below & HALVES) >> 1)) : c;
}

// A texel with a shade in 16.16 added to each channel.
function shaded(c: number, r: number, g: number, b: number): number {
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

// Values walked along both sides at once, in 16.16: a value at A and B, and its steps
// toward D and C.
class Sides {
  a = 0;
  b = 0;
  private da = 0;
  private db = 0;

  set(a: number, b: number, c: number, d: number, steps: number): void {
    this.a = a * 65536 + HALF;
    this.b = b * 65536 + HALF;
    this.da = steps ? Math.trunc(((d - a) * 65536) / steps) : 0;
    this.db = steps ? Math.trunc(((c - b) * 65536) / steps) : 0;
  }

  step(): void {
    this.a += this.da;
    this.b += this.db;
  }
}

const xs = new Sides(),
  ys = new Sides(),
  shades = [new Sides(), new Sides(), new Sides()];

// The shades along the current line, from side A-D to side B-C.
function aimShades(): void {
  for (let i = 0; i < 3; i++) {
    const s = shades[i]!;
    line.shade[i] = s.a;
    line.dShade[i] = line.n ? Math.trunc((s.b - s.a) / line.n) : 0;
  }
}

function checkQuad(tex: QuadTexture, corners: readonly QuadPoint[], o: QuadOptions): void {
  if (corners.length !== 4) throw new RangeError(`quad: ${corners.length} corners`);
  for (const { x, y } of corners)
    if (!Number.isInteger(x) || !Number.isInteger(y) || Math.max(x, -x, y, -y) > COORD_MAX)
      throw new RangeError(`quad corner ${x},${y}`);
  const { w, h, texels } = tex;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || texels.length !== w * h)
    throw new RangeError(`quad texture ${w}x${h} with ${texels.length} texels`);
  for (const c of o.gouraud ?? [])
    for (const v of c)
      if (!Number.isInteger(v) || v < 0 || v > 31) throw new RangeError(`quad shade ${v}`);
}

// Draws `tex` over the corners A, B, C, D.
function quad(
  fb: SpriteBuffer,
  tex: QuadTexture,
  corners: readonly [QuadPoint, QuadPoint, QuadPoint, QuadPoint],
  o: QuadOptions = {},
): void {
  checkQuad(tex, corners, o);
  const [a, b, c, d] = corners;
  const { cx0, cy0, cx1, cy1 } = fb;
  const left = Math.min(a.x, b.x, c.x, d.x),
    right = Math.max(a.x, b.x, c.x, d.x),
    top = Math.min(a.y, b.y, c.y, d.y),
    bottom = Math.max(a.y, b.y, c.y, d.y);
  if (right < cx0 || left >= cx1 || bottom < cy0 || top >= cy1) return;
  const inside = left >= cx0 && right < cx1 && top >= cy0 && bottom < cy1;
  const g = o.gouraud;
  let fill = fillAny;
  if (inside && !o.mesh && !(g && o.blend))
    fill = g ? fillGouraud : o.blend ? fillBlend : fillReplace;
  const steps = Math.max(
    Math.abs(d.x - a.x),
    Math.abs(d.y - a.y),
    Math.abs(c.x - b.x),
    Math.abs(c.y - b.y),
  );
  xs.set(a.x, b.x, c.x, d.x, steps);
  ys.set(a.y, b.y, c.y, d.y, steps);
  if (g) shades.forEach((s, i) => s.set(g[0][i]!, g[1][i]!, g[2][i]!, g[3][i]!, steps));
  const dv = Math.trunc((tex.h * 65536) / (steps + 1));
  for (let i = 0, v = 0; i <= steps; i++, v += dv) {
    aim(xs.a >> 16, ys.a >> 16, xs.b >> 16, ys.b >> 16, tex.w);
    line.row = (v >> 16) * tex.w;
    if (g) aimShades();
    fill(fb, tex.texels, o);
    xs.step();
    ys.step();
    if (g) for (const s of shades) s.step();
  }
}

export { quad, QuadTexture, QuadPoint, QuadShade, QuadOptions };
