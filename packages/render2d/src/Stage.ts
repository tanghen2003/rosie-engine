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
//     stage.view(state.camera.x, state.camera.y);        // world coordinates from here
//     stage.tilemap(sky, skyMap, { parallax: 64 });        // a quarter of the camera's speed
//     stage.tilemap(ground, state.map, { wrap: false });
//     for (const e of state.enemies)
//       if (stage.visible(e.x, e.y, 16, 16)) stage.image(enemyFrames[e.anim], e.x, e.y);
//     stage.view();                                        // back to screen coordinates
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
// Style rules (Style.ts) make the Stage follow a console's look: `new Stage(256, 240,
// STYLE_NES)`; after render, `violations` lists what broke a rule this frame.
// `clip(x, y, w, h)` limits the commands added after it (screen coordinates); `clip()` resets
// it. `view(x, y)` makes the commands added after it take world coordinates: (x, y) is the
// world point at the picture's top-left (a camera position, see Camera2d); `view()` goes
// back to screen coordinates. `visible(x, y, w, h)` says whether a world rectangle would
// show, for skipping objects off screen. begin() resets both.
import { fixedCos, fixedSin, RasterOutput } from '@rosie-engine/core';
import {
  Image2d,
  ImageFrame,
  IndexedImage,
  Palette,
  Tileset,
  TileMap,
  checkInt,
  TILE_FLIP_X,
  TILE_FLIP_Y,
  TILE_FRONT,
  TILE_PALETTE,
} from './Image2d.js';
import { BitmapFont } from './BitmapFont.js';
import {
  Style,
  StyleEffect,
  StyleDraw,
  StyleRuleName,
  StyleViolation,
  PaletteMap,
  checkStyleRules,
  resolutionAllows,
  resolutionText,
  nearestLevel,
  hex,
} from './Style.js';

const STAGE_MAX_WIDTH = 1280;
const STAGE_MAX_HEIGHT = 720;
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
type WindowUse = {
  w1?: 'inside' | 'outside';
  w2?: 'inside' | 'outside';
  logic?: 'or' | 'and' | 'xor' | 'xnor';
};
type WindowMode = 'never' | 'inside' | 'outside' | 'always';
// A checked WindowUse: 0 off, 1 inside, 2 outside; logic 0 or, 1 and, 2 xor, 3 xnor.
type Win = { w1: number; w2: number; logic: number };
const LOGICS = ['or', 'and', 'xor', 'xnor'];

// Whether a window covers column x on the row whose spans start at b.
function covers(w: Win, spans: Int32Array, b: number, x: number): boolean {
  const in1 = x >= spans[b]! && x <= spans[b + 1]!,
    in2 = x >= spans[b + 2]! && x <= spans[b + 3]!;
  const v1 = w.w1 === 2 ? !in1 : in1,
    v2 = w.w2 === 2 ? !in2 : in2;
  if (!w.w2) return v1;
  if (!w.w1) return v2;
  return w.logic === 0
    ? v1 || v2
    : w.logic === 1
      ? v1 && v2
      : w.logic === 2
        ? v1 !== v2
        : v1 === v2;
}
const emptySpans = new Map<number, Int32Array>();
function EMPTY_SPANS(h: number): Int32Array {
  let s = emptySpans.get(h);
  if (!s) {
    s = new Int32Array(h * 4);
    for (let i = 0; i < s.length; i += 2) s[i] = 1; // left 1, right 0: empty
    emptySpans.set(h, s);
  }
  return s;
}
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

type CompositeState = {
  math: {
    subtract: boolean;
    half: boolean;
    sub: boolean;
    fixed: Uint32Array;
    background: boolean;
  } | null;
  brightness: Uint8Array | null;
  bits: 5 | 8;
  // The colour window, and its modes (0 never, 1 inside, 2 outside, 3 always).
  colorWindow: Win | null;
  clip: number;
  prevent: number;
};

const widen5 = (v: number) => (v << 3) | (v >> 2);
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

// Palette colour changes by picture row: each sets one palette entry from its line to the
// bottom of the picture, in order. Made once (or each frame, from the game's state) with
// paletteLines([...]), given to the commands it should colour.
class PaletteLines {
  readonly changes: readonly { line: number; index: number; color: number }[];
  constructor(changes: readonly { line: number; index: number; color: number }[]) {
    this.changes = changes
      .map((c, i) => ({
        line: checkInt(c.line, `palette line ${i}`, 0, STAGE_MAX_HEIGHT - 1),
        index: checkInt(c.index, `palette line ${i} index`, 0, 255),
        color: checkInt(c.color, `palette line ${i} color`, 0, 0xffffffff),
        i,
      }))
      .sort((a, b) => a.line - b.line || a.i - b.i)
      .map(({ line, index, color }) => ({ line, index, color }));
  }
}
const paletteLines = (changes: readonly { line: number; index: number; color: number }[]) =>
  new PaletteLines(changes);

// A command's colours by row: rows from starts[k] on use colors[k] (starts[0] is 0).
type RowColors = { starts: Int32Array; colors: Uint32Array[] };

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
// The colours for row y.
function colorsAt(rows: RowColors, y: number): Uint32Array {
  const s = rows.starts;
  let k = s.length - 1;
  while (k > 0 && s[k]! > y) k--;
  return rows.colors[k]!;
}

type Clip = { x0: number; y0: number; x1: number; y1: number };
// screen: 0 main, 1 sub, 2 both.
type Common = {
  layer: number;
  seq: number;
  clip: Clip;
  screen: 0 | 1 | 2;
  math: boolean;
  mosaic: number;
  window: Win | null;
};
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
  sprite: boolean;
  // Rows not drawn (spritesPerLine), from the first row of the image's span.
  skip: Uint8Array | null;
  skipFrom: number;
  // The pixels are another output's picture, copied this frame (stage.output): a GPU
  // backend uploads them again.
  live: boolean;
  // Indexed images: the palette's colours when the command was added, the offset, the
  // index limit (256: none; else index mod limit) and the resulting colour per index.
  colors: Uint32Array | null;
  offset: number;
  limit: number;
  lut: Uint32Array | null;
  // Colours by row (paletteLines), or null.
  rows: RowColors | null;
};
type TilemapCommand = Common & {
  kind: 'tilemap';
  tileset: Tileset;
  map: TileMap;
  scrollX: number;
  scrollY: number;
  wrapX: boolean;
  wrapY: boolean;
  // Indexed tilesets: colours, base offset, colours per cell palette number, the number of
  // runs a cell's palette wraps at (0: no wrap) and the index limit, as for images.
  colors: Uint32Array | null;
  offset: number;
  paletteSize: number;
  paletteCount: number;
  limit: number;
  // Which cells: 0 all, 1 those not marked front, 2 those marked front.
  cells: 0 | 1 | 2;
  rows: RowColors | null;
  // Per-row scroll added to scrollX / scrollY (lineScrollX / Y), or null.
  lineX: Int32Array | null;
  lineY: Int32Array | null;
  // The affine option, checked; outside: -1 wrap, 0 clear, else a tile number.
  affine: {
    a: number;
    b: number;
    c: number;
    d: number;
    cx: number;
    cy: number;
    outside: number;
    flipX: boolean;
    flipY: boolean;
    flipHeight: number;
  } | null;
  // affineLines as a, b, c, d per row, or null.
  affineRows: Int32Array | null;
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
// A frame for another backend: see Stage.frame().
type StageFrame = {
  width: number;
  height: number;
  background: number;
  commands: readonly Command[];
  // Palette colours to map the finished picture to (enforced palette rule), or null.
  palette: readonly number[] | 'bgr555' | null;
  // One background colour per row (lineBackground), or null.
  backgroundLines: Uint32Array | null;
  // The frame uses something a GPU backend does not draw itself (paletteLines): draw it
  // with render() and show that picture.
  software: boolean;
};

let keepWeight = false;

// d over s with weight a (0..256 = source only). The weights add up to 256, so each product
// stays below 2^32.
function blend(d: number, s: number, a: number): number {
  // Drawing a mosaic command into its own buffer: keep the weight as the alpha.
  if (keepWeight) return ((s & 0xffffff) | ((a > 255 ? 255 : a) << 24)) >>> 0;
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

function wrapAxes(w: boolean | 'x' | 'y' | undefined): { wrapX: boolean; wrapY: boolean } {
  if (w === undefined || w === true) return { wrapX: true, wrapY: true };
  if (w === false) return { wrapX: false, wrapY: false };
  if (w === 'x' || w === 'y') return { wrapX: w === 'x', wrapY: w === 'y' };
  throw new RangeError(`tilemap wrap must be true, false, 'x' or 'y', not ${String(w)}`);
}

// The colour for each of the 256 indices of indexed art drawn with `colors` from `offset`
// on: index k shows colours[offset + k] (wrapping at 256), past `limit` k wraps to k mod
// limit, and with transparentZero index 0 is transparent. Shared while the colours last.
const lutCache = new WeakMap<Uint32Array, Map<number, Uint32Array>>();
function lutFor(
  colors: Uint32Array,
  offset: number,
  transparentZero: boolean,
  limit: number,
): Uint32Array {
  let byKey = lutCache.get(colors);
  if (!byKey) lutCache.set(colors, (byKey = new Map()));
  const key = (offset * 512 + limit) * 2 + (transparentZero ? 1 : 0);
  let lut = byKey.get(key);
  if (!lut) {
    lut = new Uint32Array(256);
    for (let k = 0; k < 256; k++) {
      const j = k % limit;
      lut[k] = j === 0 && transparentZero ? 0 : colors[(offset + j) & 255]!;
    }
    byKey.set(key, lut);
  }
  return lut;
}

// Bresenham from (x0, y0) to (x1, y1), both ends included: every backend draws the same
// pixels for a line.
function linePoints(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  each: (x: number, y: number) => void,
): void {
  let x = x0,
    y = y0;
  const dx = Math.abs(x1 - x),
    dy = -Math.abs(y1 - y),
    sx = x < x1 ? 1 : -1,
    sy = y < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    each(x, y);
    if (x === x1 && y === y1) break;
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

// Picture box [x0, x1, y0, y1) holding a turned or scaled image: half extents rounded up,
// plus one, about the frame's centre.
function turnedBox(c: ImageCommand): [number, number, number, number] {
  const w = c.frame.w,
    h = c.frame.h,
    s = c.scale;
  const acos = Math.abs(fixedCos(c.angle)),
    asin = Math.abs(fixedSin(c.angle));
  const ex = Math.ceil(((acos * w + asin * h) * s) / 33554432) + 1,
    ey = Math.ceil(((asin * w + acos * h) * s) / 33554432) + 1;
  const cx = Math.floor((c.x * 65536 + w * 32768) / 65536),
    cy = Math.floor((c.y * 65536 + h * 32768) / 65536);
  return [cx - ex, cx + ex + 1, cy - ey, cy + ey + 1];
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
  private readonly style: Style;
  private readonly paletteMap: PaletteMap | null;
  private frameNo = 0;
  private found = new Map<StyleRuleName, StyleViolation>();
  private viewX = 0;
  private viewY = 0;
  private open = false;
  private prepared = false;
  private bgLines: Uint32Array | null = null;
  // Where draws go and the per-pixel marks they leave (composite).
  private target: Uint32Array;
  private mark: Uint8Array | null = null;
  private markValue = 0;
  private comp: CompositeState | null = null;
  private spans: Int32Array | null = null;
  private mathMask: Uint8Array | null = null;
  private subBuf: Uint32Array | null = null;
  private subCover: Uint8Array | null = null;
  private mosaicBuf: Uint32Array | null = null;
  // Something this frame needs the software renderer (see StageFrame.software).
  private software = false;
  // A copy of each output()'s picture, kept between frames.
  private readonly outputs = new WeakMap<RasterOutput, Image2d>();
  private dirty = true;
  // The maps tilemap() drew this frame (backgroundLayers).
  private layerMaps = new Set<TileMap>();
  // The size of the frame's first sprite (spriteSizes oneSize), text() drawing its glyphs,
  // and the next command hidden (a sub-screen-only draw with colour math left out).
  private spriteSize: string | null = null;
  private inText = false;
  private hideNext = false;

  constructor(
    readonly width: number,
    readonly height: number,
    style: Style = {},
  ) {
    checkInt(width, 'stage width', 1, STAGE_MAX_WIDTH);
    checkInt(height, 'stage height', 1, STAGE_MAX_HEIGHT);
    this.style = checkStyleRules(style);
    const res = style.resolution;
    if (res?.mode === 'enforce' && !resolutionAllows(res, width, height))
      throw new RangeError(
        `the style's resolution is ${resolutionText(res)}, not ${width}x${height}`,
      );
    this.paletteMap = style.palette ? new PaletteMap(style.palette.colors) : null;
    this.pixels = new Uint32Array(width * height).fill(this.background);
    this.bytes = new Uint8ClampedArray(this.pixels.buffer);
    this.target = this.pixels;
    this.clipRect = { x0: 0, y0: 0, x1: width, y1: height };
  }

  // Commands added since begin().
  get commands(): number {
    return this.list.length;
  }

  // Starts a frame: forgets the previous frame's commands and resets the clip. The
  // background fills the picture before any command (opaque; its alpha is ignored).
  // `frame` (the game's frame number) turns the spritesPerLine flicker.
  begin(background = 0xff000000, frame = 0): void {
    this.background = (color(background) | 0xff000000) >>> 0;
    this.frameNo = checkInt(frame, 'frame', 0, Number.MAX_SAFE_INTEGER);
    this.found = new Map();
    this.list = [];
    this.clipRect = { x0: 0, y0: 0, x1: this.width, y1: this.height };
    this.viewX = this.viewY = 0;
    this.open = true;
    this.prepared = false;
    this.bgLines = null;
    this.software = false;
    this.comp = null;
    this.spans = null;
    this.layerMaps = new Set();
    this.spriteSize = null;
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

  // World coordinates for the commands added after it: (x, y) is the world point at the
  // picture's top-left. No arguments: screen coordinates again.
  view(x = 0, y = 0): void {
    this.check();
    this.viewX = coord(x, 'view x');
    this.viewY = coord(y, 'view y');
  }

  // Whether the rectangle (x, y, w, h), in the current coordinates, overlaps the clip.
  visible(x: number, y: number, w: number, h: number): boolean {
    const c = this.clipRect,
      sx = x - this.viewX,
      sy = y - this.viewY;
    return sx < c.x1 && sy < c.y1 && sx + w > c.x0 && sy + h > c.y0;
  }

  // Violations found in the last rendered frame, one per broken rule (renders first if
  // commands were added since).
  get violations(): StyleViolation[] {
    this.render();
    return [...this.found.values()];
  }

  image(frame: ImageFrame, x: number, y: number, o: ImageOptions = {}): void {
    const common = this.common(o);
    const sx = coord(x, 'x') - this.viewX,
      sy = coord(y, 'y') - this.viewY;
    const sprite = o.sprite ?? true;
    if (!this.inText && !this.drawAllowed(sprite ? 'sprite' : 'image', sx, sy)) return;
    let angle = checkInt(o.angle ?? 0, 'angle', -COORD_LIMIT, COORD_LIMIT),
      scale = checkInt(o.scale ?? 256, 'scale', 1, 4096);
    const st = this.style;
    if (st.rotation && angle % 4096 !== 0) {
      this.report('rotation', 'image drawn turned', sx, sy);
      if (st.rotation === 'enforce') angle = 0;
    }
    if (st.scale && scale !== 256) {
      this.report('scale', `image drawn at scale ${scale}/256`, sx, sy);
      if (st.scale === 'enforce') scale = 256;
    }
    const ss = st.spriteSizes;
    if (ss && (o.sprite ?? true) && !ss.sizes.some(([w, h]) => w === frame.w && h === frame.h)) {
      const allowed = ss.sizes.map(([w, h]) => `${w}x${h}`).join(', ');
      this.report('spriteSizes', `a ${frame.w}x${frame.h} image (allowed: ${allowed})`, sx, sy);
      if (ss.mode === 'enforce') return;
    }
    const size = `${frame.w}x${frame.h}`;
    if (ss?.oneSize && sprite && this.spriteSize !== null && this.spriteSize !== size) {
      this.report(
        'spriteSizes',
        `a ${size} image; this frame's sprites are ${this.spriteSize}`,
        sx,
        sy,
      );
      if (ss.mode === 'enforce') return;
    }
    const img = frame.image;
    if (st.indexedArt && !(img instanceof IndexedImage && img.transparentZero)) {
      this.report('indexedArt', 'an RGBA image, or an indexed one whose index 0 is opaque', sx, sy);
      if (st.indexedArt === 'enforce') return;
    }
    const sa = st.spriteArea;
    if (sa && sprite && (sx < sa.left || sy < sa.top)) {
      this.report(
        'spriteArea',
        `a sprite at (${sx}, ${sy}); sprites start at x ${sa.left}, y ${sa.top}`,
        sx,
        sy,
      );
      if (sa.mode === 'enforce') return;
    }
    let tint = o.tint === undefined ? undefined : color(o.tint);
    if (st.tint && tint !== undefined) {
      this.report('tint', 'image drawn tinted', sx, sy);
      if (st.tint === 'enforce') tint = undefined;
    }
    if (sprite) this.spriteSize ??= size;
    this.add({
      kind: 'image',
      ...common,
      frame,
      x: sx,
      y: sy,
      flipX: !!o.flipX,
      flipY: !!o.flipY,
      alpha: this.alphaRule(alpha16(o.alpha), sx, sy),
      tint,
      angle,
      scale,
      sprite,
      skip: null,
      skipFrom: 0,
      live: !!o.live,
      ...this.paletted(frame, o, sx, sy),
    });
  }

  // A copy of one integer per picture row, or null.
  private lines(v: ArrayLike<number> | undefined, name: string): Int32Array | null {
    if (v === undefined) return null;
    if (v.length !== this.height)
      throw new RangeError(`${name}: ${v.length} values, one per row (${this.height})`);
    const out = new Int32Array(this.height);
    for (let i = 0; i < out.length; i++) out[i] = coord(v[i]!, name);
    return out;
  }

  private affineOption(o: TilemapOptions): Pick<TilemapCommand, 'affine' | 'affineRows'> {
    if (!o.affine) {
      if (o.affineLines) throw new RangeError('affineLines needs the affine option');
      return { affine: null, affineRows: null };
    }
    const f = o.affine;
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
      flipHeight: checkInt(f.flipHeight ?? this.height, 'affine flipHeight', 1, 4096),
    };
    let rows: Int32Array | null = null;
    if (o.affineLines) {
      const v = o.affineLines;
      if (v.length !== this.height)
        throw new RangeError(`affineLines: ${v.length} matrices, one per row (${this.height})`);
      rows = new Int32Array(this.height * 4);
      for (let y = 0; y < this.height; y++)
        for (let k = 0; k < 4; k++) rows[y * 4 + k] = m(v[y]![k]!, `line ${y}`);
    }
    // Style: a turned or scaled map is reported like a turned or scaled image.
    const turned = (A: number, B: number, C: number, D: number) => B !== 0 || C !== 0 || A !== D;
    const scaled = (A: number, D: number) => A !== 256 || D !== 256;
    let isTurned = turned(affine.a, affine.b, affine.c, affine.d),
      isScaled = scaled(affine.a, affine.d);
    if (rows)
      for (let y = 0; y < this.height; y++) {
        const [A, B, C, D] = rows.subarray(y * 4, y * 4 + 4) as unknown as number[];
        isTurned ||= turned(A!, B!, C!, D!);
        isScaled ||= scaled(A!, D!);
      }
    const st = this.style;
    let drop = false;
    if (st.rotation && isTurned) {
      this.report('rotation', 'tilemap drawn turned (affine)');
      drop ||= st.rotation === 'enforce';
    }
    if (st.scale && isScaled) {
      this.report('scale', 'tilemap drawn scaled (affine)');
      drop ||= st.scale === 'enforce';
    }
    if (drop) return { affine: null, affineRows: null };
    // The GPU computes in 32-bit integers: past that, the frame is drawn in software.
    const most = (v: ArrayLike<number> | undefined) => {
      let n = 0;
      if (v) for (let i = 0; i < v.length; i++) n = Math.max(n, Math.abs(v[i]!));
      return n;
    };
    const reach =
      Math.max(
        Math.abs((o.scrollX ?? 0) - affine.cx) + most(o.lineScrollX),
        Math.abs((o.scrollY ?? 0) - affine.cy) + most(o.lineScrollY),
        Math.abs(affine.cx) + this.width,
        Math.abs(this.viewX) + Math.abs(this.viewY) + Math.abs(affine.cx),
        Math.abs(affine.cy) + this.height,
      ) * 32768;
    if (reach >= 0x40000000) this.software = true;
    return { affine, affineRows: rows };
  }

  // One background colour per picture row, under everything (a sky gradient, a backdrop
  // that changes colour below the horizon). Alpha is ignored. Until the next begin().
  lineBackground(colors: ArrayLike<number>): void {
    this.check();
    if (colors.length !== this.height)
      throw new RangeError(
        `lineBackground: ${colors.length} colours, one per row (${this.height})`,
      );
    const out = new Uint32Array(this.height);
    for (let i = 0; i < out.length; i++) out[i] = (color(colors[i]!) | 0xff000000) >>> 0;
    if (!this.allows('lineBackground', true)) return;
    this.bgLines = out;
    this.dirty = true;
  }

  // The palette fields of an image command, with the colorsPerTile and subPalettes rules.
  private paletted(
    frame: ImageFrame,
    o: ImageOptions,
    x: number,
    y: number,
  ): {
    colors: Uint32Array | null;
    offset: number;
    limit: number;
    lut: Uint32Array | null;
    rows: RowColors | null;
  } {
    const img = frame.image;
    if (!(img instanceof IndexedImage)) {
      if (o.palette || o.paletteOffset !== undefined || o.paletteLines)
        throw new RangeError('palette, paletteOffset and paletteLines are for indexed images');
      return { colors: null, offset: 0, limit: 256, lut: null, rows: null };
    }
    const pal = o.palette ?? img.palette;
    if (!pal)
      throw new RangeError(
        "an indexed image needs a palette: the image's own or the palette option",
      );
    let offset = checkInt(o.paletteOffset ?? 0, 'paletteOffset', 0, 255);
    const limit = this.indexLimit(img.maxIndex(frame.sx, frame.sy, frame.w, frame.h), x, y);
    const sp = this.style.subPalettes;
    if (sp && (offset % sp.size !== 0 || offset >= sp.size * sp.count)) {
      this.report(
        'subPalettes',
        `palette offset ${offset} is not one of ${sp.count} runs of ${sp.size}`,
        x,
        y,
      );
      if (sp.mode === 'enforce') offset = (Math.floor(offset / sp.size) % sp.count) * sp.size;
    }
    const colors = pal.snapshot();
    const rows = rowColors(
      colors,
      this.allows('paletteLines', o.paletteLines) ? o.paletteLines : undefined,
    );
    if (rows) this.software = true;
    return {
      colors,
      offset,
      limit,
      lut: lutFor(colors, offset, img.transparentZero, limit),
      rows,
    };
  }

  // The colorsPerTile rule for art whose largest index is `largest`: the index limit to
  // draw with (256: none).
  private indexLimit(largest: number, x?: number, y?: number, n = 1): number {
    const rule = this.style.colorsPerTile;
    if (!rule || largest < rule.limit) return 256;
    this.report(
      'colorsPerTile',
      `indexed art uses index ${largest}; the limit is ${rule.limit} colours`,
      x,
      y,
      n,
    );
    return rule.mode === 'enforce' ? rule.limit : 256;
  }

  // Draws another RasterOutput's picture (a virtual NES or SNES, another Stage, ...) as an
  // image with its top-left at (x, y): it takes the image options (layer, scale, alpha,
  // flips, ...) and the style rules like any image. The picture is read now, so present
  // the source first; drawing one source twice in a frame shows the same picture twice.
  output(source: RasterOutput, x: number, y: number, o: OutputOptions = {}): void {
    this.check();
    if (source === this) throw new Error('a Stage cannot draw itself');
    const bytes = source.render();
    let img = this.outputs.get(source);
    if (!img || img.width !== source.width || img.height !== source.height) {
      img = new Image2d(source.width, source.height);
      this.outputs.set(source, img);
    }
    if (bytes.length !== img.pixels.length * 4)
      throw new RangeError(
        `output picture: ${bytes.length} bytes, expected ${img.pixels.length * 4} for ${source.width}x${source.height}`,
      );
    new Uint8Array(img.pixels.buffer, img.pixels.byteOffset, bytes.length).set(bytes);
    const n = this.list.length;
    this.image(img.frame(), x, y, { ...o, sprite: o.sprite ?? false });
    if (this.list.length > n) (this.list[n] as ImageCommand).live = true;
  }

  tilemap(tileset: Tileset, map: TileMap, o: TilemapOptions = {}): void {
    const p = checkInt(o.parallax ?? 256, 'parallax', -4096, 4096);
    const ts = this.style.tileSize;
    if (ts && !ts.sizes.includes(tileset.size)) {
      const allowed = ts.sizes.join(' or ');
      if (ts.mode === 'enforce')
        throw new RangeError(`the style allows ${allowed}-pixel tiles, not ${tileset.size}`);
      this.report('tileSize', `${tileset.size}-pixel tiles (allowed: ${allowed})`);
    }
    this.check();
    if (!this.drawAllowed('tilemap')) return;
    const ia = this.style.indexedArt,
      ti = tileset.image;
    if (ia && !(ti instanceof IndexedImage && ti.transparentZero)) {
      this.report('indexedArt', 'an RGBA tileset, or an indexed one whose index 0 is opaque');
      if (ia === 'enforce') return;
    }
    const bl = this.style.backgroundLayers;
    if (bl && !this.layerMaps.has(map)) {
      if (this.layerMaps.size >= bl.limit) {
        this.report('backgroundLayers', `more than ${bl.limit} tilemap layers in a frame`);
        if (bl.mode === 'enforce') return;
      }
      this.layerMaps.add(map);
    }
    const common = this.common(o);
    const lineScroll = this.allows('lineScroll', o.lineScrollX || o.lineScrollY);
    const affine = this.allows('affine', o.affine);
    const front =
      o.frontLayer === undefined || !this.allows('frontLayer', true)
        ? null
        : checkInt(o.frontLayer, 'frontLayer', -LAYER_LIMIT, LAYER_LIMIT);
    const c: TilemapCommand = {
      kind: 'tilemap',
      ...common,
      tileset,
      map,
      scrollX: coord(o.scrollX ?? 0, 'scrollX') + Math.floor((this.viewX * p) / 256),
      scrollY: coord(o.scrollY ?? 0, 'scrollY') + Math.floor((this.viewY * p) / 256),
      ...wrapAxes(o.wrap),
      ...this.tilePalette(tileset, o),
      cells: front === null ? 0 : 1,
      lineX: lineScroll ? this.lines(o.lineScrollX, 'lineScrollX') : null,
      lineY: lineScroll ? this.lines(o.lineScrollY, 'lineScrollY') : null,
      ...this.affineOption(affine ? o : { ...o, affine: undefined, affineLines: undefined }),
    };
    this.add(c);
    if (front !== null) this.add({ ...c, layer: front, seq: this.list.length, cells: 2 });
  }

  private tilePalette(
    tileset: Tileset,
    o: TilemapOptions,
  ): Pick<TilemapCommand, 'colors' | 'offset' | 'paletteSize' | 'paletteCount' | 'limit' | 'rows'> {
    const img = tileset.image;
    if (!(img instanceof IndexedImage)) {
      if (
        o.palette ||
        o.paletteOffset !== undefined ||
        o.paletteSize !== undefined ||
        o.paletteLines
      )
        throw new RangeError(
          'palette, paletteOffset, paletteSize and paletteLines are for indexed tilesets',
        );
      return {
        colors: null,
        offset: 0,
        paletteSize: 16,
        paletteCount: 0,
        limit: 256,
        rows: null,
      };
    }
    const pal = o.palette ?? img.palette;
    if (!pal)
      throw new RangeError(
        "an indexed tileset needs a palette: the image's own or the palette option",
      );
    let offset = checkInt(o.paletteOffset ?? 0, 'paletteOffset', 0, 255),
      size = checkInt(o.paletteSize ?? 16, 'paletteSize', 1, 256),
      count = 0;
    const sp = this.style.subPalettes;
    if (sp) {
      if (size !== sp.size) {
        this.report('subPalettes', `paletteSize ${size}; the style's runs are ${sp.size} colours`);
        if (sp.mode === 'enforce') size = sp.size;
      }
      if (offset % sp.size !== 0 || offset >= sp.size * sp.count) {
        this.report(
          'subPalettes',
          `palette offset ${offset} is not one of ${sp.count} runs of ${sp.size}`,
        );
        if (sp.mode === 'enforce') offset = (Math.floor(offset / sp.size) % sp.count) * sp.size;
      }
      if (sp.mode === 'enforce') count = sp.count;
    }
    const cpt = this.style.colorsPerTile;
    const colors = pal.snapshot();
    const rows = rowColors(
      colors,
      this.allows('paletteLines', o.paletteLines) ? o.paletteLines : undefined,
    );
    if (rows) this.software = true;
    return {
      rows,
      colors,
      offset,
      paletteSize: size,
      paletteCount: count,
      limit: cpt?.mode === 'enforce' ? cpt.limit : 256,
    };
  }

  rect(x: number, y: number, w: number, h: number, c: number, o: ShapeOptions = {}): void {
    this.check();
    if (!this.drawAllowed('rect')) return;
    this.add({
      kind: 'rect',
      ...this.common(o),
      x: coord(x, 'x') - this.viewX,
      y: coord(y, 'y') - this.viewY,
      w: checkInt(w, 'width', 0, COORD_LIMIT),
      h: checkInt(h, 'height', 0, COORD_LIMIT),
      color: color(c),
      alpha: this.alphaRule(alpha16(o.alpha), x - this.viewX, y - this.viewY),
    });
  }

  // From (x0, y0) to (x1, y1), both ends included.
  line(x0: number, y0: number, x1: number, y1: number, c: number, o: ShapeOptions = {}): void {
    this.check();
    if (!this.drawAllowed('line')) return;
    this.add({
      kind: 'line',
      ...this.common(o),
      x0: coord(x0, 'x0') - this.viewX,
      y0: coord(y0, 'y0') - this.viewY,
      x1: coord(x1, 'x1') - this.viewX,
      y1: coord(y1, 'y1') - this.viewY,
      color: color(c),
      alpha: this.alphaRule(alpha16(o.alpha), x0 - this.viewX, y0 - this.viewY),
    });
  }

  // Draws `text` with its top-left at (x, y); returns the width of its widest line.
  text(font: BitmapFont, text: string, x: number, y: number, o: TextOptions = {}): number {
    this.check();
    coord(x, 'x');
    coord(y, 'y');
    const draw = this.drawAllowed('text', x - this.viewX, y - this.viewY);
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
      if (g && draw) {
        this.inText = true;
        try {
          this.image(g, cx, cy, { layer: o.layer, alpha: o.alpha, tint: o.tint, sprite: false });
        } finally {
          this.inText = false;
        }
      }
      cx += font.advance;
    }
    return Math.max(widest, cx - x);
  }

  // The picture as RGBA bytes. Draws the commands added since begin() once; later calls
  // without new commands return the same picture.
  render(): Uint8ClampedArray {
    if (!this.dirty) return this.bytes;
    this.dirty = false;
    this.prepare();
    if (this.bgLines)
      for (let y = 0, W = this.width; y < this.height; y++)
        this.pixels.fill(this.bgLines[y]!, y * W, y * W + W);
    else this.pixels.fill(this.background);
    const k = this.comp,
      N = this.width * this.height;
    this.target = this.pixels;
    this.mark = null;
    if (k?.math) {
      this.mathMask ??= new Uint8Array(N);
      this.mathMask.fill(k.math.background ? 1 : 0);
      this.mark = this.mathMask;
    }
    for (const c of this.list) {
      if (c.clip.x0 >= c.clip.x1 || c.clip.y0 >= c.clip.y1 || c.screen === 1) continue;
      this.markValue = c.math ? 1 : 0;
      this.draw(c);
    }
    if (k?.math?.sub) {
      this.subBuf ??= new Uint32Array(N);
      this.subCover ??= new Uint8Array(N);
      this.subBuf.fill(0xff000000);
      this.subCover.fill(0);
      this.target = this.subBuf;
      this.mark = this.subCover;
      this.markValue = 1;
      for (const c of this.list)
        if (c.screen !== 0 && c.clip.x0 < c.clip.x1 && c.clip.y0 < c.clip.y1) this.draw(c);
    }
    this.target = this.pixels;
    this.mark = null;
    if (k) this.finish(k);
    if (this.paletteMap) this.applyPalette(this.paletteMap, this.style.palette!.mode);
    return this.bytes;
  }

  // The frame as a draw list, for another backend (StageGl): commands in drawing order, with
  // the style rules applied except `palette`, which the backend applies to the finished
  // picture. Closes the frame like render(). The list belongs to the Stage: read it before
  // the next begin().
  frame(): StageFrame {
    this.prepare();
    return {
      width: this.width,
      height: this.height,
      background: this.background,
      commands: this.list,
      palette: this.style.palette?.mode === 'enforce' ? this.style.palette.colors : null,
      backgroundLines: this.bgLines,
      software: this.software,
    };
  }

  // Once per frame: sorts the commands and applies the rules that need the whole list.
  private prepare(): void {
    if (this.prepared) return;
    this.prepared = true;
    this.open = false;
    this.list.sort((a, b) => a.layer - b.layer || a.seq - b.seq);
    const res = this.style.resolution;
    if (res && !resolutionAllows(res, this.width, this.height))
      this.report(
        'resolution',
        `the picture is ${this.width}x${this.height}, the style's ${resolutionText(res)}`,
      );
    const st = this.style;
    const dropped = st.spritesPerFrame ? this.spriteFrame() : null;
    if (st.spritesPerLine) this.spriteLines(dropped);
    if (
      st.colorsPerTile ||
      st.subPalettes ||
      st.paletteBlock ||
      st.tileCount ||
      st.paletteRanges?.tilemap ||
      (st.effects && !st.effects.allowed.includes('tileFlip'))
    ) {
      const shown = new Map<Tileset, Set<number>>();
      for (const c of this.list) {
        if (c.kind !== 'tilemap') continue;
        const fixes = this.checkCells(c, shown);
        if (fixes.length) {
          const attrs = c.map.attrs.slice();
          for (let k = 0; k < fixes.length; k += 2) attrs[fixes[k]!] = fixes[k + 1]!;
          c.map = { ...c.map, attrs };
        }
      }
      const tc = st.tileCount;
      if (tc)
        for (const ids of shown.values())
          if (ids.size > tc.limit)
            this.report(
              'tileCount',
              `${ids.size} different tiles of one tileset shown; the limit is ${tc.limit}`,
              undefined,
              undefined,
              ids.size - tc.limit,
            );
    }
    if (st.scrollPlane) for (const c of this.list) if (c.kind === 'tilemap') this.planeCheck(c);
    if (st.onePalette) this.onePaletteCheck();
    if (st.paletteRanges?.sprite) this.spriteRanges(st.paletteRanges.sprite);
    if (st.clip) this.clipCheck(st.clip.lefts);
  }

  // scrollPlane: the cells each row shows, at their place in the plane.
  private planeCheck(c: TilemapCommand): void {
    const rule = this.style.scrollPlane!,
      clip = c.clip;
    if (c.affine || clip.x0 >= clip.x1 || clip.y0 >= clip.y1) return;
    const { size, count } = c.tileset;
    const pw = Math.max(1, Math.floor(rule.width / size)),
      ph = Math.max(1, Math.floor(rule.height / size));
    const k = rule.block ? Math.max(1, Math.floor(rule.block / size)) : 0,
      bw = k ? Math.ceil(pw / k) : 0;
    const { width: mw, height: mh, tiles, attrs } = c.map;
    const plane = new Int32Array(pw * ph).fill(-1);
    const block = k ? new Int16Array(bw * Math.ceil(ph / k)).fill(-1) : null;
    const mod = (v: number, m: number) => ((v % m) + m) % m;
    let clash = 0,
      mixed = 0;
    for (let y = clip.y0; y < clip.y1; y++) {
      const sx = c.scrollX + (c.lineX ? c.lineX[y]! : 0),
        sy = c.scrollY + (c.lineY ? c.lineY[y]! : 0);
      const cy = Math.floor((sy + y) / size),
        my = c.wrapY ? mod(cy, mh) : cy;
      for (let x = clip.x0; x < clip.x1;) {
        const wx = sx + x,
          cx = Math.floor(wx / size);
        x += size - mod(wx, size);
        const mx = c.wrapX ? mod(cx, mw) : cx;
        let v = 0,
          pal = -1;
        if (mx >= 0 && my >= 0 && mx < mw && my < mh) {
          const i = my * mw + mx,
            id = tiles[i]!,
            a = attrs[i]!;
          const hidden = (c.cells === 1 && a & TILE_FRONT) || (c.cells === 2 && !(a & TILE_FRONT));
          if (id && id <= count && !hidden) {
            v = id * 4 + (a & TILE_FLIP_X ? 1 : 0) + (a & TILE_FLIP_Y ? 2 : 0);
            pal = a & TILE_PALETTE;
          }
        }
        const pcx = mod(cx, pw),
          pcy = mod(cy, ph),
          at = pcy * pw + pcx;
        if (plane[at]! < 0) plane[at] = v;
        else if (plane[at] !== v) clash++;
        if (block && pal >= 0) {
          const b = Math.floor(pcy / k) * bw + Math.floor(pcx / k);
          if (block[b]! < 0) block[b] = pal;
          else if (block[b] !== pal) mixed++;
        }
      }
    }
    if (clash)
      this.report(
        'scrollPlane',
        `different cells shown at one place of the ${rule.width}x${rule.height} plane`,
        undefined,
        undefined,
        clash,
      );
    if (mixed)
      this.report(
        'scrollPlane',
        `two palettes in one ${rule.block}x${rule.block} block of the plane`,
        undefined,
        undefined,
        mixed,
      );
  }

  // onePalette: the colours of every indexed draw match the first one's.
  private onePaletteCheck(): void {
    let first: Uint32Array | null = null,
      differ = 0;
    for (const c of this.list) {
      if ((c.kind !== 'image' && c.kind !== 'tilemap') || !c.colors) continue;
      if (c.clip.x0 >= c.clip.x1 || c.clip.y0 >= c.clip.y1) continue;
      if (!first) first = c.colors;
      else if (c.colors !== first) {
        const n = Math.max(first.length, c.colors.length);
        for (let i = 0; i < n; i++)
          if ((first[i] ?? 0) !== (c.colors[i] ?? 0)) {
            differ++;
            break;
          }
      }
    }
    if (differ)
      this.report(
        'onePalette',
        'indexed draws with different colours',
        undefined,
        undefined,
        differ,
      );
  }

  // paletteRanges for sprites: the colours an indexed sprite's indices reach.
  private spriteRanges([lo, hi]: readonly [number, number]): void {
    let bad = 0,
      first: ImageCommand | null = null;
    for (const c of this.list) {
      if (c.kind !== 'image' || !c.sprite || !c.colors) continue;
      if (c.clip.x0 >= c.clip.x1 || c.clip.y0 >= c.clip.y1) continue;
      const f = c.frame,
        m = (f.image as IndexedImage).maxIndex(f.sx, f.sy, f.w, f.h);
      if (c.offset < lo || c.offset + Math.min(m, c.limit - 1) > hi) {
        bad++;
        first ??= c;
      }
    }
    if (first)
      this.report(
        'paletteRanges',
        `sprite colours outside ${lo}..${hi} (palette offset ${first.offset})`,
        first.x,
        first.y,
        bad,
      );
  }

  // clip: whole picture or right of one of `lefts`, one per kind (tilemaps, images).
  private clipCheck(lefts: readonly number[]): void {
    const W = this.width,
      H = this.height;
    const seen = { tilemap: -1, image: -1 };
    let bad = 0;
    for (const c of this.list) {
      const k = c.clip;
      if (k.x0 >= k.x1 || k.y0 >= k.y1) continue;
      const full = k.x0 === 0 && k.y0 === 0 && k.x1 === W && k.y1 === H;
      if (!full && !(k.y0 === 0 && k.y1 === H && k.x1 === W && lefts.includes(k.x0))) {
        bad++;
        continue;
      }
      if (c.kind !== 'tilemap' && c.kind !== 'image') continue;
      if (seen[c.kind] < 0) seen[c.kind] = k.x0;
      else if (seen[c.kind] !== k.x0) bad++;
    }
    if (bad)
      this.report(
        'clip',
        `clips other than the whole picture or right of ${lefts.join(' or ')}, one per kind`,
        undefined,
        undefined,
        bad,
      );
  }

  // spritesPerFrame: counts the images that show, front-most first; with enforce the
  // images past the limit are not drawn (every row skipped). Returns those.
  private spriteFrame(): Set<ImageCommand> {
    const rule = this.style.spritesPerFrame!;
    const out = new Set<ImageCommand>();
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i]!;
      if (c.kind !== 'image' || !c.sprite) continue;
      const s = this.span(c);
      if (!s || ++n <= rule.limit || rule.mode !== 'enforce') continue;
      c.skip = new Uint8Array(s[1] - s[0]).fill(1);
      c.skipFrom = s[0];
      out.add(c);
    }
    if (n > rule.limit)
      this.report(
        'spritesPerFrame',
        `${n} images on the picture; the limit is ${rule.limit}`,
        undefined,
        undefined,
        n - rule.limit,
      );
    return out;
  }

  // An affine map can show any cell: all are checked (maps up to 65536 cells).
  private checkAllCells(c: TilemapCommand, shown: Map<Tileset, Set<number>>): number[] {
    const { width: mw, height: mh } = c.map;
    if (mw * mh > 65536) return [];
    return this.checkCells(
      {
        ...c,
        affine: null,
        lineX: null,
        lineY: null,
        wrapX: false,
        wrapY: false,
        scrollX: 0,
        scrollY: 0,
        clip: { x0: 0, y0: 0, x1: mw * c.tileset.size, y1: mh * c.tileset.size },
      },
      shown,
    );
  }

  // The cell rules for the cells of a tilemap that show: colorsPerTile, subPalettes and
  // paletteBlock (indexed tilesets), and tileCount (adds the tiles shown to `shown`).
  // Returns the paletteBlock fixes: pairs of cell index and the block's palette number.
  private checkCells(c: TilemapCommand, shown: Map<Tileset, Set<number>>): number[] {
    if (c.affine) return this.checkAllCells(c, shown);
    const { size, columns, count } = c.tileset,
      img = c.tileset.image as IndexedImage,
      clip = c.clip;
    const fixes: number[] = [];
    if (clip.x0 >= clip.x1 || clip.y0 >= clip.y1) return fixes;
    const { width: mw, height: mh, tiles, attrs } = c.map;
    const indexed = !!c.colors;
    const sp = indexed ? this.style.subPalettes : undefined,
      cpt = indexed ? this.style.colorsPerTile : undefined,
      pb = indexed ? this.style.paletteBlock : undefined,
      pr = indexed ? this.style.paletteRanges?.tilemap : undefined;
    const fx = this.style.effects;
    const flipRule = fx && !fx.allowed.includes('tileFlip') ? fx : null;
    const countEmpty = !!this.style.tileCount?.countEmpty;
    let flips = 0,
      outside = 0;
    let ids: Set<number> | undefined;
    if (this.style.tileCount) {
      ids = shown.get(c.tileset);
      if (!ids) shown.set(c.tileset, (ids = new Set()));
    }
    // paletteBlock: a block is k x k cells; its palette is its first non-empty cell's.
    const k = pb ? Math.max(1, Math.floor(pb.size / size)) : 1;
    const blockPalette = (mx: number, my: number): number => {
      const bx = mx - (mx % k),
        by = my - (my % k);
      for (let y = by; y < Math.min(by + k, mh); y++)
        for (let x = bx; x < Math.min(bx + k, mw); x++)
          if (tiles[y * mw + x]) return attrs[y * mw + x]! & TILE_PALETTE;
      return 0;
    };
    let badBlock = 0;
    const base = Math.floor(c.offset / c.paletteSize);
    let badRun = 0,
      badTile = 0,
      largest = 0;
    // With per-line scroll, every cell some row could show.
    const range = (v: Int32Array | null): [number, number] => {
      if (!v) return [0, 0];
      let lo = Infinity,
        hi = -Infinity;
      for (let y = clip.y0; y < clip.y1; y++) {
        lo = Math.min(lo, v[y]!);
        hi = Math.max(hi, v[y]!);
      }
      return [lo, hi];
    };
    const [xl, xh] = range(c.lineX),
      [yl, yh] = range(c.lineY);
    const tx0 = Math.floor((clip.x0 + c.scrollX + xl) / size),
      tx1 = Math.min(Math.floor((clip.x1 - 1 + c.scrollX + xh) / size), tx0 + 2 * mw),
      ty0 = Math.floor((clip.y0 + c.scrollY + yl) / size),
      ty1 = Math.min(Math.floor((clip.y1 - 1 + c.scrollY + yh) / size), ty0 + 2 * mh);
    const seen = new Uint8Array(mw * mh);
    for (let ty = ty0; ty <= ty1; ty++) {
      const my = c.wrapY ? ((ty % mh) + mh) % mh : ty;
      if (my < 0 || my >= mh) continue;
      for (let tx = tx0; tx <= tx1; tx++) {
        const mx = c.wrapX ? ((tx % mw) + mw) % mw : tx;
        if (mx < 0 || mx >= mw) continue;
        const i = my * mw + mx,
          id = tiles[i]!,
          a = attrs[i]!;
        if (seen[i]) continue;
        seen[i] = 1;
        if (!id || id > count) {
          if (countEmpty) ids?.add(0);
          continue;
        }
        if ((c.cells === 1 && a & TILE_FRONT) || (c.cells === 2 && !(a & TILE_FRONT))) continue;
        ids?.add(id);
        let na = a;
        if (pb) {
          const want = blockPalette(mx, my);
          if ((a & TILE_PALETTE) !== want) {
            badBlock++;
            if (pb.mode === 'enforce') na = (na & ~TILE_PALETTE) | want;
          }
        }
        if (flipRule && a & (TILE_FLIP_X | TILE_FLIP_Y)) {
          flips++;
          if (flipRule.mode === 'enforce') na &= ~(TILE_FLIP_X | TILE_FLIP_Y);
        }
        if (na !== a) fixes.push(i, na);
        if (pr) {
          const p = na & TILE_PALETTE;
          const run = c.paletteCount
            ? ((base + p) % c.paletteCount) * c.paletteSize
            : c.offset + p * c.paletteSize;
          if (run < pr[0] || run + c.paletteSize - 1 > pr[1]) outside++;
        }
        if (sp && base + (a & TILE_PALETTE) >= sp.count) badRun++;
        if (cpt) {
          const t = id - 1;
          const m = img.maxIndex((t % columns) * size, Math.floor(t / columns) * size, size, size);
          if (m >= cpt.limit) {
            badTile++;
            largest = Math.max(largest, m);
          }
        }
      }
    }
    if (badRun)
      this.report(
        'subPalettes',
        `tile palette numbers past the style's ${sp!.count} runs`,
        undefined,
        undefined,
        badRun,
      );
    if (badTile) this.indexLimit(largest, undefined, undefined, badTile);
    if (flips)
      this.report(
        'effects',
        `tileFlip is not allowed (allowed: ${flipRule!.allowed.join(', ') || 'none'})`,
        undefined,
        undefined,
        flips,
      );
    if (outside)
      this.report(
        'paletteRanges',
        `tilemap colours outside ${pr![0]}..${pr![1]}`,
        undefined,
        undefined,
        outside,
      );
    if (badBlock)
      this.report(
        'paletteBlock',
        `cells whose palette differs from their ${pb!.size}x${pb!.size} block's`,
        undefined,
        undefined,
        badBlock,
      );
    return fixes;
  }

  private report(rule: StyleRuleName, message: string, x?: number, y?: number, n = 1): void {
    const v = this.found.get(rule);
    if (v) v.count += n;
    else this.found.set(rule, { rule, count: n, message, ...(x === undefined ? {} : { x, y }) });
  }

  private alphaRule(a: number, x: number, y: number): number {
    const rule = this.style.alpha;
    if (!rule || rule.levels.includes(a)) return a;
    this.report('alpha', `alpha ${a}/16 (allowed: ${rule.levels.join(', ')})`, x, y);
    return rule.mode === 'enforce' ? nearestLevel(rule.levels, a) : a;
  }

  // Picture rows an image covers inside its clip, or null when it is outside the clip.
  private span(c: ImageCommand): [number, number] | null {
    const clip = c.clip;
    const box =
      c.angle === 0 && c.scale === 256
        ? [c.x, c.x + c.frame.w, c.y, c.y + c.frame.h]
        : turnedBox(c);
    const x0 = box[0]!,
      x1 = box[1]!,
      y0 = Math.max(box[2]!, clip.y0),
      y1 = Math.min(box[3]!, clip.y1);
    if (y0 >= y1 || Math.max(x0, clip.x0) >= Math.min(x1, clip.x1)) return null;
    return [y0, y1];
  }

  // spritesPerLine: counts images per row, front-most first (rotated by the frame with
  // flicker), and marks the rows past the limit.
  private spriteLines(dropped: Set<ImageCommand> | null): void {
    const rule = this.style.spritesPerLine!;
    const sprites: [ImageCommand, number, number][] = [];
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i]!;
      if (c.kind !== 'image' || !c.sprite || dropped?.has(c)) continue;
      c.skip = null;
      const s = this.span(c);
      if (s) sprites.push([c, s[0], s[1]]);
    }
    const n = sprites.length;
    if (n === 0) return;
    const start = rule.flicker ? this.frameNo % n : 0;
    const count = new Uint16Array(this.height);
    let over = 0,
      firstRow = -1,
      most = 0;
    for (let k = 0; k < n; k++) {
      const [c, y0, y1] = sprites[(start + k) % n]!;
      for (let y = y0; y < y1; y++) {
        const m = ++count[y]!;
        if (m <= rule.limit) continue;
        if (m === rule.limit + 1) over++;
        if (firstRow < 0 || y < firstRow) firstRow = y;
        if (rule.mode === 'enforce') {
          if (!c.skip) {
            c.skip = new Uint8Array(y1 - y0);
            c.skipFrom = y0;
          }
          c.skip[y - y0] = 1;
        }
      }
    }
    if (over === 0) return;
    for (let y = 0; y < this.height; y++) most = Math.max(most, count[y]!);
    this.report(
      'spritesPerLine',
      `rows with more than ${rule.limit} images; first row ${firstRow}, most on one row ${most}`,
      0,
      firstRow,
      over,
    );
  }

  private applyPalette(pm: PaletteMap, mode: 'check' | 'enforce'): void {
    const px = this.pixels;
    let off = 0,
      first = -1,
      firstColor = 0;
    for (let i = 0; i < px.length; i++) {
      const c = px[i]!,
        m = pm.map(c);
      if (m === c) continue;
      if (first < 0) {
        first = i;
        firstColor = c;
      }
      off++;
      if (mode === 'enforce') px[i] = m;
    }
    if (off) {
      const x = first % this.width,
        y = (first / this.width) | 0;
      const was = mode === 'enforce' ? 'was' : 'is';
      this.report(
        'palette',
        `pixels outside the palette; first at (${x}, ${y}) ${was} ${hex(firstColor)}`,
        x,
        y,
        off,
      );
    }
  }

  private check(): void {
    if (!this.open) throw new Error('call begin() at the start of each frame before drawing');
  }
  private common(o: LayerOption): Common {
    this.check();
    const fields = this.compositeFields(o);
    const hidden = this.hideNext;
    this.hideNext = false;
    return {
      layer: checkInt(o.layer ?? 0, 'layer', -LAYER_LIMIT, LAYER_LIMIT),
      seq: this.list.length,
      clip: hidden ? { x0: 0, y0: 0, x1: 0, y1: 0 } : this.clipRect,
      ...fields,
    };
  }

  // Whether a frame may use a kind of draw (the draws rule): reports one the style does
  // not allow; with enforce the caller does not draw it.
  private drawAllowed(kind: StyleDraw, x?: number, y?: number): boolean {
    const rule = this.style.draws;
    if (!rule || rule.allowed.includes(kind)) return true;
    this.report(
      'draws',
      `${kind} is not allowed (allowed: ${rule.allowed.join(', ') || 'none'})`,
      x,
      y,
    );
    return rule.mode !== 'enforce';
  }
  private compositeFields(o: LayerOption): Pick<Common, 'screen' | 'math' | 'mosaic' | 'window'> {
    const sc = o.screen ?? 'main';
    if (sc !== 'main' && sc !== 'sub' && sc !== 'both')
      throw new RangeError(`screen must be 'main', 'sub' or 'both', not ${String(sc)}`);
    let mosaic = checkInt(o.mosaic ?? 1, 'mosaic', 1, 16);
    let screen: 0 | 1 | 2 = sc === 'main' ? 0 : sc === 'sub' ? 1 : 2;
    let window = checkWindow(o.window, 'window');
    let math = !!o.math;
    if (!this.allows('colorMath', math || screen !== 0)) {
      // Without colour math the sub screen does not show.
      math = false;
      if (screen === 1) this.hideNext = true;
      screen = 0;
    }
    if (!this.allows('mosaic', mosaic > 1)) mosaic = 1;
    if (!this.allows('window', window)) window = null;
    if (screen !== 0 || mosaic > 1 || window) this.software = true;
    return { screen, math, mosaic, window };
  }

  // Whether a draw may use an effect (the effects rule): reports one the style does not
  // allow; with enforce the caller leaves it out. `used` is falsy when it is not used.
  private allows(effect: StyleEffect, used: unknown): boolean {
    const rule = this.style.effects;
    if (!used || !rule || rule.allowed.includes(effect)) return true;
    this.report(
      'effects',
      `${effect} is not allowed (allowed: ${rule.allowed.join(', ') || 'none'})`,
    );
    return rule.mode !== 'enforce';
  }

  // Colour math, brightness and their precision for this frame (see the header). Until
  // the next begin(); a later call replaces the earlier one.
  composite(o: CompositeOptions): void {
    this.check();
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
      const fixed = new Uint32Array(this.height).fill(color(m.fixed ?? 0) & 0xffffff);
      if (m.fixedLines) {
        if (m.fixedLines.length !== this.height)
          throw new RangeError(
            `fixedLines: ${m.fixedLines.length} colours, one per row (${this.height})`,
          );
        for (let y = 0; y < this.height; y++) fixed[y] = color(m.fixedLines[y]!) & 0xffffff;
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
      if (b < 15) brightness = new Uint8Array(this.height).fill(b);
    } else {
      if (b.length !== this.height)
        throw new RangeError(`brightness: ${b.length} values, one per row (${this.height})`);
      brightness = new Uint8Array(this.height);
      for (let y = 0; y < this.height; y++)
        brightness[y] = checkInt(b[y]!, `brightness line ${y}`, 0, 15);
    }
    const cw = o.colorWindow;
    const colorWindow = checkWindow(cw, 'colorWindow');
    let clip = windowMode(cw?.clip, 'colorWindow clip'),
      prevent = windowMode(cw?.prevent, 'colorWindow prevent');
    if (!this.allows('colorMath', math)) math = null;
    if (!this.allows('brightness', brightness)) brightness = null;
    if (!this.allows('window', clip || (math && prevent))) clip = prevent = 0;
    this.comp =
      math || brightness || clip
        ? { math, brightness, bits, colorWindow, clip: clip, prevent: math ? prevent : 0 }
        : null;
    if (this.comp) this.software = true;
    this.dirty = true;
  }

  // The two window spans (see the header): each { left, right } or one per row. Until the
  // next begin(); unset spans are empty.
  windowSpans(
    w1: WindowSpan | ArrayLike<WindowSpan>,
    w2: WindowSpan | ArrayLike<WindowSpan> = { left: 1, right: 0 },
  ): void {
    this.check();
    const out = new Int32Array(this.height * 4);
    [w1, w2].forEach((w, k) => {
      const name = `window ${k + 1}`;
      const one = !('length' in w);
      if (!one && w.length !== this.height)
        throw new RangeError(`${name}: ${w.length} spans, one per row (${this.height})`);
      for (let y = 0; y < this.height; y++) {
        const sp = one ? w : (w as ArrayLike<WindowSpan>)[y]!;
        out[y * 4 + k * 2] = coord(sp.left, `${name} left`);
        out[y * 4 + k * 2 + 1] = coord(sp.right, `${name} right`);
      }
    });
    this.spans = out;
    this.dirty = true;
  }

  // Draws one command into this.target (through a buffer for mosaic and windows).
  private draw(c: Command): void {
    if (c.mosaic > 1 || c.window) return this.drawMosaic(c);
    if (c.kind === 'image') {
      if (c.angle === 0 && c.scale === 256) this.drawPlain(c);
      else this.drawTransformed(c);
    } else if (c.kind === 'tilemap') {
      if (c.affine) this.drawAffine(c);
      else this.drawTilemap(c);
    } else if (c.kind === 'rect') this.drawRect(c);
    else this.drawLine(c);
  }

  private drawMosaic(c: Command): void {
    const W = this.width,
      n = c.mosaic,
      clip = c.clip;
    const buf = (this.mosaicBuf ??= new Uint32Array(W * this.height));
    // Block corners can sit above / left of the clip: clear from there.
    const bx0 = clip.x0 - (clip.x0 % n),
      by0 = clip.y0 - (clip.y0 % n);
    for (let y = by0; y < clip.y1; y++) buf.fill(0, y * W + bx0, y * W + clip.x1);
    const target = this.target,
      mk = this.mark,
      mv = this.markValue;
    this.target = buf;
    this.mark = null;
    keepWeight = true;
    try {
      this.draw({ ...c, mosaic: 1, window: null } as Command);
    } finally {
      keepWeight = false;
      this.target = target;
      this.mark = mk;
    }
    const win = c.window,
      spans = this.spans ?? EMPTY_SPANS(this.height);
    for (let y = clip.y0; y < clip.y1; y++) {
      const row = (y - (y % n)) * W;
      for (let x = clip.x0, di = y * W + x; x < clip.x1; x++, di++) {
        if (win && covers(win, spans, y * 4, x)) continue;
        const p = buf[row + x - (x % n)]!,
          pa = p >>> 24;
        if (!pa) continue;
        target[di] = pa === 255 ? (p | 0xff000000) >>> 0 : blend(target[di]!, p, pa);
        if (mk) mk[di] = mv;
      }
    }
  }

  // Colour math and brightness over the finished main picture.
  private finish(k: CompositeState): void {
    const px = this.pixels,
      W = this.width,
      five = k.bits === 5,
      top = five ? 31 : 255;
    const m = k.math,
      mask = this.mathMask,
      sub = this.subBuf,
      cover = this.subCover;
    const ch = (v: number) => (five ? (v & 255) >> 3 : v & 255);
    const out = (v: number) => (five ? widen5(v) : v);
    for (let y = 0; y < this.height; y++) {
      const br = k.brightness ? k.brightness[y]! : 15;
      if (br === 0) {
        px.fill(0xff000000, y * W, y * W + W);
        continue;
      }
      const fixed = m ? m.fixed[y]! : 0;
      const cw = k.colorWindow,
        spans = this.spans ?? EMPTY_SPANS(this.height);
      for (let x = 0, i = y * W; x < W; x++, i++) {
        let doMath = m !== null && mask![i] === 1;
        let c = px[i]!;
        if (k.clip || k.prevent) {
          const inside = cw !== null && covers(cw, spans, y * 4, x);
          const hit = (mode: number) => mode === 3 || (mode === 1 ? inside : mode === 2 && !inside);
          if (hit(k.clip)) c = 0xff000000;
          if (doMath && hit(k.prevent)) doMath = false;
        }
        if (!doMath && br === 15) {
          px[i] = c;
          continue;
        }
        let r = ch(c),
          g = ch(c >>> 8),
          b = ch(c >>> 16);
        if (doMath && m) {
          const fromSub = m.sub && cover![i] === 1;
          const o = fromSub ? sub![i]! : fixed;
          const half = m.half && !(m.sub && !fromSub);
          const r2 = ch(o),
            g2 = ch(o >>> 8),
            b2 = ch(o >>> 16);
          if (m.subtract) {
            r = Math.max(0, r - r2);
            g = Math.max(0, g - g2);
            b = Math.max(0, b - b2);
          } else {
            r += r2;
            g += g2;
            b += b2;
          }
          if (half) {
            r >>= 1;
            g >>= 1;
            b >>= 1;
          }
          r = Math.min(top, r);
          g = Math.min(top, g);
          b = Math.min(top, b);
        }
        if (br < 15) {
          r = (r * (br + 1)) >> 4;
          g = (g * (br + 1)) >> 4;
          b = (b * (br + 1)) >> 4;
        }
        px[i] = (out(r) | (out(g) << 8) | (out(b) << 16) | 0xff000000) >>> 0;
      }
    }
  }

  private add(c: Command): void {
    this.list.push(c);
    this.dirty = true;
  }

  private drawPlain(c: ImageCommand): void {
    const f = c.frame;
    let lut = c.lut;
    const rows = c.rows,
      tz = rows ? (f.image as IndexedImage).transparentZero : false,
      src = lut ? null : (f.image as Image2d).pixels,
      idx = lut ? (f.image as IndexedImage).indices : null,
      sw = f.image.width,
      dst = this.target,
      mk = this.mark,
      mv = this.markValue,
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
    const skip = c.skip,
      from = c.skipFrom;
    for (let y = y0; y < y1; y++) {
      if (skip && skip[y - from]) continue;
      if (rows) lut = lutFor(colorsAt(rows, y), c.offset, tz, c.limit);
      const ry = y - c.y;
      const sy = f.sy + (c.flipY ? f.h - 1 - ry : ry);
      let si = sy * sw + f.sx + (c.flipX ? f.w - 1 - (x0 - c.x) : x0 - c.x);
      let di = y * W + x0;
      for (let x = x0; x < x1; x++, si += step, di++) {
        let t = lut === null ? src![si]! : lut[idx![si]!]!;
        const ta = t >>> 24;
        if (ta === 0) continue;
        if (tint !== undefined) t = tinted(t, tint);
        if (ta === 255 && a16 === 16) dst[di] = t;
        else dst[di] = blend(dst[di]!, t, ((ta + (ta >> 7)) * a16) >> 4);
        if (mk) mk[di] = mv;
      }
    }
  }

  // Rotation and scale about the frame's centre: each destination pixel is mapped back to
  // the frame (16.16 coordinates, stepped per pixel) and takes the nearest texel.
  private drawTransformed(c: ImageCommand): void {
    const f = c.frame;
    let lut = c.lut;
    const rows = c.rows,
      tz = rows ? (f.image as IndexedImage).transparentZero : false,
      src = lut ? null : (f.image as Image2d).pixels,
      idx = lut ? (f.image as IndexedImage).indices : null,
      sw = f.image.width,
      dst = this.target,
      mk = this.mark,
      mv = this.markValue,
      W = this.width,
      clip = c.clip;
    const w = f.w,
      h = f.h,
      s = c.scale;
    const cos = fixedCos(c.angle),
      sin = fixedSin(c.angle);
    const cxF = c.x * 65536 + w * 32768,
      cyF = c.y * 65536 + h * 32768;
    const box = turnedBox(c);
    const x0 = Math.max(box[0], clip.x0),
      x1 = Math.min(box[1], clip.x1),
      y0 = Math.max(box[2], clip.y0),
      y1 = Math.min(box[3], clip.y1);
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
    const skip = c.skip,
      from = c.skipFrom;
    for (let y = y0; y < y1; y++) {
      if (skip && skip[y - from]) continue;
      if (rows) lut = lutFor(colorsAt(rows, y), c.offset, tz, c.limit);
      const ry = y * 65536 + 32768 - cyF;
      let u = Math.trunc((rx0 * cos + ry * sin) / div) + ub,
        v = Math.trunc((ry * cos - rx0 * sin) / div) + vb;
      let di = y * W + x0;
      for (let x = x0; x < x1; x++, u += dux, v += dvx, di++) {
        const tx = u >> 16,
          ty = v >> 16;
        if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
        const si = (f.sy + (c.flipY ? h - 1 - ty : ty)) * sw + f.sx + (c.flipX ? w - 1 - tx : tx);
        let t = lut === null ? src![si]! : lut[idx![si]!]!;
        const ta = t >>> 24;
        if (ta === 0) continue;
        if (tint !== undefined) t = tinted(t, tint);
        if (ta === 255 && a16 === 16) dst[di] = t;
        else dst[di] = blend(dst[di]!, t, ((ta + (ta >> 7)) * a16) >> 4);
        if (mk) mk[di] = mv;
      }
    }
  }

  private drawTilemap(c: TilemapCommand): void {
    const { image, size, columns, count, opaque } = c.tileset;
    const indexed = c.colors !== null;
    const src = indexed ? null : (image as Image2d).pixels,
      idx = indexed ? (image as IndexedImage).indices : null,
      sw = image.width,
      dst = this.target,
      mk = this.mark,
      mv = this.markValue,
      W = this.width,
      clip = c.clip;
    const { width: mw, height: mh, tiles, attrs } = c.map;
    const pw = mw * size,
      ph = mh * size;
    const { wrapX, wrapY, cells } = c;
    // Colours per cell palette number, made when first needed (again when the row's colours
    // change, with paletteLines).
    let luts: (Uint32Array | undefined)[] = [],
      rowColorsNow = c.colors;
    const lutOf = (p: number): Uint32Array => {
      let l = luts[p];
      if (!l) {
        const run = c.paletteCount
          ? ((Math.floor(c.offset / c.paletteSize) + p) % c.paletteCount) * c.paletteSize
          : c.offset + p * c.paletteSize;
        l = luts[p] = lutFor(rowColorsNow!, run, (image as IndexedImage).transparentZero, c.limit);
      }
      return l;
    };
    const { lineX, lineY, rows } = c;
    for (let y = clip.y0; y < clip.y1; y++) {
      if (rows) {
        const now = colorsAt(rows, y);
        if (now !== rowColorsNow) {
          rowColorsNow = now;
          luts = [];
        }
      }
      let wy = y + c.scrollY + (lineY ? lineY[y]! : 0);
      if (wrapY) wy = ((wy % ph) + ph) % ph;
      else if (wy < 0 || wy >= ph) continue;
      const row = Math.floor(wy / size) * mw,
        ty = wy % size;
      let x = clip.x0,
        wx = clip.x0 + c.scrollX + (lineX ? lineX[y]! : 0);
      if (wrapX) wx = ((wx % pw) + pw) % pw;
      else if (wx < 0) {
        x -= wx; // the map starts to the right of the clip's left edge
        wx = 0;
      }
      while (x < clip.x1 && wx < pw) {
        const tx = wx % size,
          run = Math.min(size - tx, clip.x1 - x);
        const cell = row + Math.floor(wx / size),
          id = tiles[cell]!,
          a = attrs[cell]!;
        if (
          id &&
          id <= count &&
          !(cells === 1 && a & TILE_FRONT) &&
          !(cells === 2 && !(a & TILE_FRONT))
        ) {
          const t = id - 1,
            ox = (t % columns) * size,
            sy = Math.floor(t / columns) * size + (a & TILE_FLIP_Y ? size - 1 - ty : ty);
          let di = y * W + x;
          if (!indexed && !(a & TILE_FLIP_X)) {
            let si = sy * sw + ox + tx;
            if (opaque) {
              if (mk) mk.fill(mv, di, di + run);
              for (let k = 0; k < run; k++) dst[di++] = src![si++]!;
            } else
              for (let k = 0; k < run; k++, si++, di++) {
                const p = src![si]!,
                  pa = p >>> 24;
                if (pa) {
                  dst[di] = pa === 255 ? p : blend(dst[di]!, p, pa + (pa >> 7));
                  if (mk) mk[di] = mv;
                }
              }
          } else {
            // Flipped across, or indexed: one texel at a time.
            const flip = (a & TILE_FLIP_X) !== 0,
              lut = indexed ? lutOf(a & TILE_PALETTE) : null;
            let si = sy * sw + ox + (flip ? size - 1 - tx : tx);
            const step = flip ? -1 : 1;
            for (let k = 0; k < run; k++, si += step, di++) {
              const p = lut === null ? src![si]! : lut[idx![si]!]!,
                pa = p >>> 24;
              if (pa) {
                dst[di] = pa === 255 ? p : blend(dst[di]!, p, pa + (pa >> 7));
                if (mk) mk[di] = mv;
              }
            }
          }
        }
        x += run;
        wx += run;
        if (wx >= pw && wrapX) wx -= pw;
      }
    }
  }

  // A tilemap through its matrix: one texel per picture pixel.
  private drawAffine(c: TilemapCommand): void {
    const m = c.affine!;
    const { image, size, columns, count } = c.tileset;
    const indexed = c.colors !== null;
    const src = indexed ? null : (image as Image2d).pixels,
      idx = indexed ? (image as IndexedImage).indices : null,
      sw = image.width,
      dst = this.target,
      mk = this.mark,
      mv = this.markValue,
      W = this.width,
      clip = c.clip;
    const { width: mw, height: mh, tiles, attrs } = c.map;
    const pw = mw * size,
      ph = mh * size;
    const { lineX, lineY, rows, cells, affineRows } = c;
    let luts: (Uint32Array | undefined)[] = [],
      rowColorsNow = c.colors;
    const tz = indexed && (image as IndexedImage).transparentZero;
    const lutOf = (p: number): Uint32Array =>
      (luts[p] ??= lutFor(
        rowColorsNow!,
        c.paletteCount
          ? ((Math.floor(c.offset / c.paletteSize) + p) % c.paletteCount) * c.paletteSize
          : c.offset + p * c.paletteSize,
        tz,
        c.limit,
      ));
    const q = (v: number) => Math.floor(v / 64) * 64;
    for (let y = clip.y0; y < clip.y1; y++) {
      if (rows) {
        const now = colorsAt(rows, y);
        if (now !== rowColorsNow) {
          rowColorsNow = now;
          luts = [];
        }
      }
      const A = affineRows ? affineRows[y * 4]! : m.a,
        B = affineRows ? affineRows[y * 4 + 1]! : m.b,
        C = affineRows ? affineRows[y * 4 + 2]! : m.c,
        D = affineRows ? affineRows[y * 4 + 3]! : m.d;
      const hx = c.scrollX + (lineX ? lineX[y]! : 0) - m.cx,
        vy = c.scrollY + (lineY ? lineY[y]! : 0) - m.cy;
      const sy = m.flipY ? m.flipHeight - 1 - y : y;
      const baseX = q(A * hx) + q(B * vy) + q(B * sy) + m.cx * 256,
        baseY = q(C * hx) + q(D * vy) + q(D * sy) + m.cy * 256;
      for (let x = clip.x0; x < clip.x1; x++) {
        const sx = m.flipX ? W - 1 - x : x;
        let px = Math.floor((baseX + A * sx) / 256),
          py = Math.floor((baseY + C * sx) / 256);
        let id: number,
          a = 0;
        if (px < 0 || py < 0 || px >= pw || py >= ph) {
          if (m.outside === 0) continue;
          if (m.outside > 0) {
            id = m.outside;
            px = ((px % size) + size) % size;
            py = ((py % size) + size) % size;
          } else {
            px = ((px % pw) + pw) % pw;
            py = ((py % ph) + ph) % ph;
            const cell = Math.floor(py / size) * mw + Math.floor(px / size);
            id = tiles[cell]!;
            a = attrs[cell]!;
          }
        } else {
          const cell = Math.floor(py / size) * mw + Math.floor(px / size);
          id = tiles[cell]!;
          a = attrs[cell]!;
        }
        if (!id || id > count) continue;
        if ((cells === 1 && a & TILE_FRONT) || (cells === 2 && !(a & TILE_FRONT))) continue;
        let lx = px % size,
          ly = py % size;
        if (a & TILE_FLIP_X) lx = size - 1 - lx;
        if (a & TILE_FLIP_Y) ly = size - 1 - ly;
        const t = id - 1;
        const si = (Math.floor(t / columns) * size + ly) * sw + (t % columns) * size + lx;
        const p = indexed ? lutOf(a & TILE_PALETTE)[idx![si]!]! : src![si]!,
          pa = p >>> 24;
        const di = y * W + x;
        if (pa) {
          dst[di] = pa === 255 ? p : blend(dst[di]!, p, pa + (pa >> 7));
          if (mk) mk[di] = mv;
        }
      }
    }
  }

  private drawRect(c: RectCommand): void {
    const clip = c.clip,
      dst = this.target,
      mk = this.mark,
      mv = this.markValue,
      W = this.width;
    const x0 = Math.max(c.x, clip.x0),
      x1 = Math.min(c.x + c.w, clip.x1),
      y0 = Math.max(c.y, clip.y0),
      y1 = Math.min(c.y + c.h, clip.y1);
    if (x0 >= x1 || y0 >= y1 || c.alpha === 0) return;
    const solid = (c.color | 0xff000000) >>> 0,
      a = c.alpha * 16;
    for (let y = y0; y < y1; y++) {
      if (a === 256) dst.fill(solid, y * W + x0, y * W + x1);
      else
        for (let di = y * W + x0, e = y * W + x1; di < e; di++) dst[di] = blend(dst[di]!, solid, a);
      if (mk) mk.fill(mv, y * W + x0, y * W + x1);
    }
  }

  // Bresenham: integer steps, both ends included.
  private drawLine(c: LineCommand): void {
    if (c.alpha === 0) return;
    const clip = c.clip,
      dst = this.target,
      mk = this.mark,
      mv = this.markValue,
      W = this.width;
    const solid = (c.color | 0xff000000) >>> 0,
      a = c.alpha * 16;
    linePoints(c.x0, c.y0, c.x1, c.y1, (x, y) => {
      if (x >= clip.x0 && x < clip.x1 && y >= clip.y0 && y < clip.y1) {
        const di = y * W + x;
        dst[di] = a === 256 ? solid : blend(dst[di]!, solid, a);
        if (mk) mk[di] = mv;
      }
    });
  }
}

export {
  Stage,
  StageFrame,
  Command as DrawCommand,
  ImageCommand,
  TilemapCommand,
  RectCommand,
  LineCommand,
  Clip,
  linePoints,
  lutFor,
  PaletteLines,
  paletteLines,
  Affine,
  CompositeOptions,
  WindowSpan,
  WindowUse,
  WindowMode,
  RowColors,
  colorsAt,
  turnedBox,
  ImageOptions,
  TextOptions,
  OutputOptions,
  ShapeOptions,
  TilemapOptions,
  STAGE_MAX_WIDTH,
  STAGE_MAX_HEIGHT,
};
