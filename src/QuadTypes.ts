// What quads are drawn from: textures with their colors in them or with numbers into a table
// or the color memory, corners, and the options of a drawing. And the 16-bit words the
// picture holds.
// A word with bit 15 is a color (quadColor). One without is a palette code: the number of a
// color in the PlaneUnit's color memory (bits 0-10), and which of its four sprite mixes
// (bits 11-12) and priorities (bits 13-14) the pixel has. Only colors can be shaded and
// mixed with each other; a color always has priority and mix 0. 0 is an empty pixel.
import { SpriteBuffer } from './SpriteBuffer.js';

// w x h texels, row by row; 0 is transparent. The others are, by the kind of texture:
// - colors: the words themselves;
type QuadColors = { w: number; h: number; texels: Uint16Array };
// - table: 1..15, places in a table of 16 words (its first is not used);
type QuadTable = { w: number; h: number; texels: Uint8Array; table: Uint16Array };
// - bank: added to the drawing's `bank`, below `colors`.
type QuadBank = { w: number; h: number; texels: Uint8Array; colors: 16 | 64 | 128 | 256 };
type QuadTexture = QuadColors | QuadTable | QuadBank;

type QuadPoint = { x: number; y: number };
type QuadCorners = readonly [a: QuadPoint, b: QuadPoint, c: QuadPoint, d: QuadPoint];

// What a corner adds to the texture: red, green and blue, 0..31 (16 adds nothing).
type QuadShade = readonly [r: number, g: number, b: number];

// How a pixel is worked out from its texel and the pixel below:
// - replace: the texel;
// - half: the texel at half brightness;
// - blend: the average of both, or the texel where no color is below;
// - shadow: the pixel below at half brightness, whatever the texel's color; nothing where
//   no color is below.
type QuadCalc = 'replace' | 'half' | 'blend' | 'shadow';

type QuadDraw = {
  calc?: QuadCalc;
  // Draws only the pixels whose x + y is even.
  mesh?: boolean;
  // Where a bank texture's colors start (paletteCode).
  bank?: number;
};
// One shade for each of A, B, C and D. Not with 'shadow'.
type QuadOptions = QuadDraw & { gouraud?: readonly [QuadShade, QuadShade, QuadShade, QuadShade] };
type LineOptions = QuadDraw & { gouraud?: readonly [QuadShade, QuadShade] };

const COORD_MAX = 8191;
const CALCS = ['replace', 'half', 'blend', 'shadow'];

// The palette code of color `first` of the color memory, with a sprite priority and mix
// (0..3, see PlaneUnit.setSprites). For a bank texture `first` is a multiple of its colors.
function paletteCode(first: number, o: { priority?: number; mix?: number } = {}): number {
  const { priority = 0, mix = 0 } = o;
  if (!Number.isInteger(first) || first < 0 || first > 2047)
    throw new RangeError(`palette code ${first}`);
  for (const v of [priority, mix])
    if (!Number.isInteger(v) || v < 0 || v > 3) throw new RangeError(`palette code select ${v}`);
  return (priority << 13) | (mix << 11) | first;
}

function checkTexture(tex: QuadTexture, o: QuadDraw): void {
  const { w, h, texels } = tex;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || texels.length !== w * h)
    throw new RangeError(`quad texture ${w}x${h} with ${texels.length} texels`);
  if ('table' in tex && tex.table.length !== 16)
    throw new RangeError(`quad table of ${tex.table.length} colors`);
  const bank = o.bank ?? 0;
  const colors = 'colors' in tex ? tex.colors : 1;
  if (!Number.isInteger(bank) || bank < 0 || bank > 0x7fff || bank % colors)
    throw new RangeError(`quad bank ${bank} for ${colors} colors`);
}

function checkPoints(points: readonly QuadPoint[], count: number): void {
  if (points.length !== count) throw new RangeError(`quad: ${points.length} corners`);
  for (const { x, y } of points)
    if (!Number.isInteger(x) || !Number.isInteger(y) || Math.max(x, -x, y, -y) > COORD_MAX)
      throw new RangeError(`quad corner ${x},${y}`);
}

function checkDraw(o: QuadOptions | LineOptions): void {
  if (o.calc !== undefined && !CALCS.includes(o.calc))
    throw new RangeError(`quad calc ${String(o.calc)}`);
  if (!o.gouraud) return;
  if (o.calc === 'shadow') throw new RangeError('quad shadow has no gouraud');
  for (const c of o.gouraud)
    for (const v of c)
      if (!Number.isInteger(v) || v < 0 || v > 31) throw new RangeError(`quad shade ${v}`);
}

// Whether a box of pixels (edges included) is all where `fb` may draw.
function inView(fb: SpriteBuffer, x0: number, y0: number, x1: number, y1: number): boolean {
  if (x0 < fb.cx0 || x1 >= fb.cx1 || y0 < fb.cy0 || y1 >= fb.cy1) return false;
  const o = fb.hole;
  return !o || x1 < o.x0 || x0 >= o.x1 || y1 < o.y0 || y0 >= o.y1;
}

export {
  QuadColors,
  QuadTable,
  QuadBank,
  QuadTexture,
  QuadPoint,
  QuadCorners,
  QuadShade,
  QuadCalc,
  QuadDraw,
  QuadOptions,
  LineOptions,
  paletteCode,
  checkTexture,
  checkPoints,
  checkDraw,
  inView,
};
