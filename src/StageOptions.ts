// Stage's drawing options: their types and the checks that turn them into command fields
// (the style rules are the Stage's and StyleChecker's).
//
// Options:
//   image   flipX, flipY; alpha 0..16 (16 = opaque, times the pixel's own alpha); tint
//           (RGBA: each channel scales the image's, 255 = unchanged); angle in ANGLE_UNITS
//           (4096 per turn, clockwise) and scale in 8.8 (256 = 1x, 1..4096), both about the
//           frame's centre; nearest-texel sampling. Indexed images (IndexedImage) take
//           palette (default: the image's own) and paletteOffset (added to every index).
//   tilemap scrollX, scrollY; wrap (default true: the map repeats; 'x' or 'y': repeats along
//           that axis only, as for a parallax background; false: nothing outside it); parallax in 8.8 (256 = moves with the view, 128 = half as fast, 0 = fixed).
//           Only the visible part is drawn, whatever the map's size. Tile numbers past the
//           tileset draw nothing.
//           Indexed tilesets take palette, paletteOffset and paletteSize (default 16): a
//           cell with palette number p draws with colours paletteOffset + p * paletteSize
//           on. Cell flips apply to any tileset; cells marked front (tileAttr) are drawn
//           on frontLayer when it is given (in front of sprites, as a console's priority
//           bit), else with the rest.
//           Per-line effects (raster effects, a console's scroll splits and HDMA):
//           lineScrollX / lineScrollY add one value per picture row to the scroll (a
//           status bar that does not scroll, wavy water, parallax bands).
//   affine (tilemaps): a 2x2 matrix in 8.8 turning and scaling the map about a centre, for
//           rotating maps and (with affineLines, one matrix per row) perspective floors.
//           The integer steps are the SNES's Mode 7, so a SNES picture translates exactly:
//           for picture row y and column x (flipped when asked),
//             hx = scrollX - centerX, vy = scrollY - centerY (per row with lineScroll)
//             px = (q(a*hx) + q(b*vy) + q(b*y) + centerX*256 + a*x) >> 8
//             py = (q(c*hx) + q(d*vy) + q(d*y) + centerY*256 + c*x) >> 8
//           where q rounds down to a multiple of 64. Outside the map: 'wrap' (default),
//           'clear', or a tile number shown everywhere outside. `wrap` is not used.
//   paletteLines (images and tilemaps with indexed art): palette colour changes that
//           apply from a picture row down (a sky gradient, water below a line).
//   lineBackground(colors): one background colour per picture row.
//
// Composite (a console's main and sub screens, colour math, master brightness, mosaic):
//   Every command takes `screen` ('main' default, 'sub' or 'both'), `math` (its pixels
//   take part in colour math) and `mosaic` (1..16: each block of that size, counted from
//   the picture's top-left, shows the command's pixel at the block's top-left).
//   stage.composite({ math, brightness, bits }) sets, for the frame:
//     math: { mode 'add' | 'subtract', half, with 'sub' | 'fixed', fixed, fixedLines,
//             background } — where the front-most main pixel came from a command with
//             `math` (or the background, with background: true), it is combined with the
//             sub screen's pixel (with: 'sub'; the fixed colour where the sub screen has
//             nothing, and then half is skipped, like the SNES) or the fixed colour.
//     brightness: 0..15 (15 full, 0 black), or one value per row.
//     bits: 8 (default) or 5: the precision of the math and brightness. 5 is the SNES's:
//             channels are taken as their top 5 bits and widened back like the SNES.
//     colorWindow: { w1, w2, logic, clip, prevent } — where its window covers ('inside'),
//             does not ('outside'), 'always' or 'never': clip makes the main pixel black
//             before the math, prevent leaves the pixel out of the math.
//   Windows: stage.windowSpans(w1, w2) sets two spans of columns, left..right inclusive
//   (left > right is empty), each fixed or one per row. A command with `window` is not
//   drawn where its window covers: w1 / w2 'inside' (the span) or 'outside' (the rest);
//   with both, logic 'or' (default), 'and', 'xor' or 'xnor'.
//   The sub screen is drawn only when math uses it; it starts black for blending. A GPU
//   backend draws frames that use any of this in software (StageFrame.software). For
//   "draw these layers, then fade them as one", draw them into their own Stage and output
//   it with alpha.
//   rect, line  alpha 0..16; the color's own alpha is ignored.
//   text    as image (no angle or scale).
import { Palette, checkInt } from './Image2d.js';
import {
  WindowUse,
  Win,
  CompositeState,
  PaletteLines,
  RowColors,
  TilemapCommand,
  color,
} from './StageFrame.js';

const COORD_LIMIT = 1 << 20;

const LAYER_LIMIT = 1 << 16;

type LayerOption = {
  layer?: number;
  screen?: 'main' | 'sub' | 'both';
  math?: boolean;
  mosaic?: number;
  window?: WindowUse;
};

type WindowSpan = { left: number; right: number };

type WindowMode = 'never' | 'inside' | 'outside' | 'always';

const LOGICS = ['or', 'and', 'xor', 'xnor'];

function checkWindow(o: WindowUse | undefined, name: string): Win | null {
  if (!o) return null;
  const side = (v: string | undefined, n: string) => {
    if (v === undefined) return 0;
    if (v !== 'inside' && v !== 'outside')
      throw new RangeError(`${name} ${n} must be 'inside' or 'outside', not ${String(v)}`);
    return v === 'inside' ? 1 : 2;
  };
  const logic = LOGICS.indexOf(o.logic ?? 'or');
  if (logic < 0)
    throw new RangeError(`${name} logic must be or, and, xor or xnor, not ${String(o.logic)}`);
  const w = { w1: side(o.w1, 'w1'), w2: side(o.w2, 'w2'), logic };
  return w.w1 || w.w2 ? w : null;
}

function windowMode(v: string | undefined, name: string): number {
  const i = ['never', 'inside', 'outside', 'always'].indexOf(v ?? 'never');
  if (i < 0)
    throw new RangeError(`${name} must be never, inside, outside or always, not ${String(v)}`);
  return i;
}

type CompositeOptions = {
  math?: {
    mode?: 'add' | 'subtract';
    half?: boolean;
    with?: 'sub' | 'fixed';
    fixed?: number;
    fixedLines?: ArrayLike<number>;
    background?: boolean;
  } | null;
  brightness?: number | ArrayLike<number>;
  bits?: 5 | 8;
  colorWindow?: WindowUse & { clip?: WindowMode; prevent?: WindowMode };
};

type ImageOptions = LayerOption & {
  flipX?: boolean;
  flipY?: boolean;
  alpha?: number;
  tint?: number;
  angle?: number;
  scale?: number;
  // Counted by the spritesPerLine rule (default true).
  sprite?: boolean;
  // Indexed images: the palette (default: the image's own) and an offset added to every
  // index (picks a run of colours, e.g. one of the NES's sub-palettes).
  palette?: Palette;
  paletteOffset?: number;
  paletteLines?: PaletteLines;
  // The image's pixels change every frame (a picture made by code): a GPU backend
  // uploads it again each frame instead of keeping the first upload.
  live?: boolean;
};

type TextOptions = LayerOption & { alpha?: number; tint?: number };

// Like an image's; an output is not a sprite unless `sprite: true`.
type OutputOptions = ImageOptions;

type ShapeOptions = LayerOption & { alpha?: number };

type TilemapOptions = LayerOption & {
  scrollX?: number;
  scrollY?: number;
  wrap?: boolean | 'x' | 'y';
  parallax?: number;
  // Indexed tilesets: as an image's, plus the colours per cell palette number.
  palette?: Palette;
  paletteOffset?: number;
  paletteSize?: number;
  // The layer for cells marked front (tileAttr); without it they draw with the rest.
  frontLayer?: number;
  paletteLines?: PaletteLines;
  // Added to scrollX / scrollY on each picture row: one integer per row (the Stage's
  // height). Copied when the command is added.
  lineScrollX?: ArrayLike<number>;
  lineScrollY?: ArrayLike<number>;
  affine?: Affine;
  // One matrix [a, b, c, d] per picture row, used instead of affine's (which must still
  // be given, for the centre and the rest).
  affineLines?: ArrayLike<readonly [number, number, number, number]>;
};

type Affine = {
  // 8.8 fixed point (256 = 1), -32768..32767.
  a: number;
  b: number;
  c: number;
  d: number;
  // World point the matrix turns about.
  centerX?: number;
  centerY?: number;
  outside?: 'wrap' | 'clear' | number;
  // Mirror the picture's columns / rows before the matrix (rows about flipHeight, default
  // the picture's height).
  flipX?: boolean;
  flipY?: boolean;
  flipHeight?: number;
};

function rowColors(base: Uint32Array, lines: PaletteLines | undefined): RowColors | null {
  if (!lines || lines.changes.length === 0) return null;
  const starts = [0],
    colors = [base];
  let cur = base;
  for (const ch of lines.changes) {
    if (ch.line !== starts[starts.length - 1]) {
      cur = cur.slice();
      starts.push(ch.line);
      colors.push(cur);
    } else if (cur === base) {
      cur = base.slice();
      colors[colors.length - 1] = cur;
    }
    cur[ch.index] = ch.color;
  }
  return { starts: Int32Array.from(starts), colors };
}

function wrapAxes(w: boolean | 'x' | 'y' | undefined): { wrapX: boolean; wrapY: boolean } {
  if (w === undefined || w === true) return { wrapX: true, wrapY: true };
  if (w === false) return { wrapX: false, wrapY: false };
  if (w === 'x' || w === 'y') return { wrapX: w === 'x', wrapY: w === 'y' };
  throw new RangeError(`tilemap wrap must be true, false, 'x' or 'y', not ${String(w)}`);
}

const coord = (v: number, name: string) => checkInt(v, name, -COORD_LIMIT, COORD_LIMIT);

const alpha16 = (v: number | undefined) => checkInt(v ?? 16, 'alpha', 0, 16);

// A copy of one integer per picture row, or null.
function perRow(v: ArrayLike<number> | undefined, name: string, height: number): Int32Array | null {
  if (v === undefined) return null;
  if (v.length !== height)
    throw new RangeError(`${name}: ${v.length} values, one per row (${height})`);
  const out = new Int32Array(height);
  for (let i = 0; i < out.length; i++) out[i] = coord(v[i]!, name);
  return out;
}

type AffineFields = NonNullable<TilemapCommand['affine']>;

// The affine option, checked (o.affine must be set), and affineLines as a, b, c, d per row.
function checkAffine(
  o: TilemapOptions,
  height: number,
): { affine: AffineFields; rows: Int32Array | null } {
  const f = o.affine!;
  const m = (v: number, n: string) => checkInt(v, `affine ${n}`, -32768, 32767);
  const affine = {
    a: m(f.a, 'a'),
    b: m(f.b, 'b'),
    c: m(f.c, 'c'),
    d: m(f.d, 'd'),
    cx: coord(f.centerX ?? 0, 'affine centerX'),
    cy: coord(f.centerY ?? 0, 'affine centerY'),
    outside:
      f.outside === undefined || f.outside === 'wrap'
        ? -1
        : f.outside === 'clear'
          ? 0
          : checkInt(f.outside, 'affine outside tile', 0, 65535),
    flipX: !!f.flipX,
    flipY: !!f.flipY,
    flipHeight: checkInt(f.flipHeight ?? height, 'affine flipHeight', 1, 4096),
  };
  let rows: Int32Array | null = null;
  if (o.affineLines) {
    const v = o.affineLines;
    if (v.length !== height)
      throw new RangeError(`affineLines: ${v.length} matrices, one per row (${height})`);
    rows = new Int32Array(height * 4);
    for (let y = 0; y < height; y++)
      for (let k = 0; k < 4; k++) rows[y * 4 + k] = m(v[y]![k]!, `line ${y}`);
  }
  return { affine, rows };
}

// composite()'s options, checked; the effects rules are applied by the Stage.
function checkComposite(o: CompositeOptions, height: number) {
  const bits = o.bits ?? 8;
  if (bits !== 5 && bits !== 8) throw new RangeError(`bits must be 5 or 8, not ${String(bits)}`);
  let math: CompositeState['math'] = null;
  if (o.math) {
    const m = o.math;
    const mode = m.mode ?? 'add';
    if (mode !== 'add' && mode !== 'subtract')
      throw new RangeError(`math mode must be 'add' or 'subtract', not ${String(mode)}`);
    const w = m.with ?? 'fixed';
    if (w !== 'sub' && w !== 'fixed')
      throw new RangeError(`math with must be 'sub' or 'fixed', not ${String(w)}`);
    const fixed = new Uint32Array(height).fill(color(m.fixed ?? 0) & 0xffffff);
    if (m.fixedLines) {
      if (m.fixedLines.length !== height)
        throw new RangeError(`fixedLines: ${m.fixedLines.length} colours, one per row (${height})`);
      for (let y = 0; y < height; y++) fixed[y] = color(m.fixedLines[y]!) & 0xffffff;
    }
    math = {
      subtract: mode === 'subtract',
      half: !!m.half,
      sub: w === 'sub',
      fixed,
      background: !!m.background,
    };
  }
  let brightness: Uint8Array | null = null;
  const b = o.brightness ?? 15;
  if (typeof b === 'number') {
    checkInt(b, 'brightness', 0, 15);
    if (b < 15) brightness = new Uint8Array(height).fill(b);
  } else {
    if (b.length !== height)
      throw new RangeError(`brightness: ${b.length} values, one per row (${height})`);
    brightness = new Uint8Array(height);
    for (let y = 0; y < height; y++) brightness[y] = checkInt(b[y]!, `brightness line ${y}`, 0, 15);
  }
  const cw = o.colorWindow;
  return {
    math,
    brightness,
    bits: bits as 5 | 8,
    colorWindow: checkWindow(cw, 'colorWindow'),
    clip: windowMode(cw?.clip, 'colorWindow clip'),
    prevent: windowMode(cw?.prevent, 'colorWindow prevent'),
  };
}

// windowSpans()'s spans as [w1 left, w1 right, w2 left, w2 right] per row.
function windowRows(
  w1: WindowSpan | ArrayLike<WindowSpan>,
  w2: WindowSpan | ArrayLike<WindowSpan>,
  height: number,
): Int32Array {
  const out = new Int32Array(height * 4);
  [w1, w2].forEach((w, k) => {
    const name = `window ${k + 1}`;
    const one = !('length' in w);
    if (!one && w.length !== height)
      throw new RangeError(`${name}: ${w.length} spans, one per row (${height})`);
    for (let y = 0; y < height; y++) {
      const sp = one ? w : (w as ArrayLike<WindowSpan>)[y]!;
      out[y * 4 + k * 2] = coord(sp.left, `${name} left`);
      out[y * 4 + k * 2 + 1] = coord(sp.right, `${name} right`);
    }
  });
  return out;
}

export {
  COORD_LIMIT,
  LAYER_LIMIT,
  LOGICS,
  checkWindow,
  windowMode,
  rowColors,
  wrapAxes,
  coord,
  alpha16,
  perRow,
  checkAffine,
  checkComposite,
  windowRows,
};
export type {
  LayerOption,
  WindowSpan,
  WindowMode,
  CompositeOptions,
  ImageOptions,
  TextOptions,
  OutputOptions,
  ShapeOptions,
  TilemapOptions,
  Affine,
  AffineFields,
};
