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
// - A gouraud shade is added to the texture: 16 leaves the texel as it is, and the sum stops
//   at 0 and 31.
// The hardware manuals do not say how the lines are stepped or where the extra pixel goes;
// those two are this module's own rules.
import { SpriteBuffer } from './SpriteBuffer.js';
import {
  LineOptions,
  QuadBank,
  QuadCorners,
  QuadOptions,
  QuadPoint,
  QuadTable,
  QuadTexture,
  checkDraw,
  checkPoints,
  checkTexture,
  inView,
} from './QuadTypes.js';
import { LineFill, aim, fillAny, fillBlend, fillGouraud, fillReplace, line } from './QuadLine.js';

const HALF = 0x8000;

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

// Draws `tex` over the corners A, B, C, D.
function quad(fb: SpriteBuffer, tex: QuadTexture, corners: QuadCorners, o: QuadOptions = {}): void {
  checkTexture(tex, o);
  checkPoints(corners, 4);
  checkDraw(o);
  const [a, b, c, d] = corners;
  const { cx0, cy0, cx1, cy1 } = fb;
  const left = Math.min(a.x, b.x, c.x, d.x),
    right = Math.max(a.x, b.x, c.x, d.x),
    top = Math.min(a.y, b.y, c.y, d.y),
    bottom = Math.max(a.y, b.y, c.y, d.y);
  if (right < cx0 || left >= cx1 || bottom < cy0 || top >= cy1) return;
  const g = o.gouraud,
    fast = pickFill(o),
    whole = inView(fb, left, top, right, bottom);
  const steps = Math.max(
    Math.abs(d.x - a.x),
    Math.abs(d.y - a.y),
    Math.abs(c.x - b.x),
    Math.abs(c.y - b.y),
  );
  xs.set(a.x, b.x, c.x, d.x, steps);
  ys.set(a.y, b.y, c.y, d.y, steps);
  if (g) shades.forEach((s, i) => s.set(g[0][i]!, g[1][i]!, g[2][i]!, g[3][i]!, steps));
  line.shaded = !!g;
  line.thin = false;
  const dv = Math.trunc((tex.h * 65536) / (steps + 1));
  const { texels } = tex;
  const ready = texels instanceof Uint16Array;
  for (let i = 0, v = 0, last = -1; i <= steps; i++, v += dv) {
    const fill = whole ? fast : fillFor(fb, fast);
    if (fill) {
      aim(xs.a >> 16, ys.a >> 16, xs.b >> 16, ys.b >> 16, tex.w);
      const row = v >> 16;
      line.row = ready ? row * tex.w : 0;
      if (!ready && row !== last) readRow(tex as QuadTable | QuadBank, (last = row), o.bank ?? 0);
      if (g) aimShades();
      fill(fb, ready ? texels : words, o);
      fb.visited += line.n + 1 + line.minor;
    }
    xs.step();
    ys.step();
    if (g) for (const s of shades) s.step();
  }
}

// How to draw the line from (xs.a, ys.a) to (xs.b, ys.b) of a quad not all in view: not at
// all when it passes the clip rectangle by, `fast` when it is all in view.
function fillFor(fb: SpriteBuffer, fast: LineFill): LineFill | null {
  const ax = xs.a >> 16,
    bx = xs.b >> 16,
    ay = ys.a >> 16,
    by = ys.b >> 16;
  const left = Math.min(ax, bx),
    right = Math.max(ax, bx),
    top = Math.min(ay, by),
    bottom = Math.max(ay, by);
  if (right < fb.cx0 || left >= fb.cx1 || bottom < fb.cy0 || top >= fb.cy1) return null;
  return inView(fb, left, top, right, bottom) ? fast : fillAny;
}

// The quickest loop that does what the options ask, for a line all in view.
function pickFill(o: QuadOptions): LineFill {
  const { calc = 'replace', gouraud, mesh } = o;
  if (mesh) return fillAny;
  if (calc === 'replace') return gouraud ? fillGouraud : fillReplace;
  return calc === 'blend' && !gouraud ? fillBlend : fillAny;
}

// The words of one row of a table or bank texture, made as the row is needed, so a table
// or a bank that changes between drawings shows at once.
let words = new Uint16Array(512);

function readRow(tex: QuadTable | QuadBank, row: number, bank: number): void {
  const { w, texels } = tex;
  if (words.length < w) words = new Uint16Array(w);
  const from = row * w;
  if ('table' in tex) for (let x = 0; x < w; x++) words[x] = word(tex.table, texels[from + x]!);
  else for (let x = 0; x < w; x++) words[x] = texels[from + x] ? bank | texels[from + x]! : 0;
}

const word = (table: Uint16Array, t: number) => (t ? table[t]! : 0);

const dot = { texels: new Uint16Array(1) };

// Draws a line of one color from a to b, both drawn, one pixel for each step along its
// longer axis.
function quadLine(
  fb: SpriteBuffer,
  color: number,
  a: QuadPoint,
  b: QuadPoint,
  o: LineOptions = {},
): void {
  checkPoints([a, b], 2);
  checkDraw(o);
  aim(a.x, a.y, b.x, b.y, 1);
  line.row = 0;
  line.thin = true;
  line.shaded = !!o.gouraud;
  for (let i = 0; o.gouraud && i < 3; i++)
    shades[i]!.set(o.gouraud[0][i]!, o.gouraud[1][i]!, 0, 0, 0);
  if (o.gouraud) aimShades();
  dot.texels[0] = color;
  fillAny(fb, dot.texels, o);
  fb.visited += line.n + 1;
}

export { quad, quadLine };
