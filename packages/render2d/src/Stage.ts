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
// STYLE_NES)` (presets from @rosie-engine/nes/render2d or snes/render2d); after render, `violations` lists what broke a rule this frame.
// `clip(x, y, w, h)` limits the commands added after it (screen coordinates); `clip()` resets
// it. `view(x, y)` makes the commands added after it take world coordinates: (x, y) is the
// world point at the picture's top-left (a camera position, see Camera2d); `view()` goes
// back to screen coordinates. `visible(x, y, w, h)` says whether a world rectangle would
// show, for skipping objects off screen. begin() resets both.
import { RasterOutput } from '@rosie-engine/core';
import {
  Image2d,
  ImageFrame,
  IndexedImage,
  Palette,
  Tileset,
  TileMap,
  checkInt,
} from './Image2d.js';
import { BitmapFont } from './BitmapFont.js';
import {
  Style,
  StyleViolation,
  checkStyleRules,
  resolutionAllows,
  resolutionText,
} from './Style.js';
import {
  STAGE_MAX_WIDTH,
  STAGE_MAX_HEIGHT,
  WindowUse,
  Win,
  CompositeState,
  PaletteLines,
  RowColors,
  Clip,
  Common,
  ImageCommand,
  TilemapCommand,
  Command,
  StageFrame,
  lutFor,
  color,
} from './StageFrame.js';
import { StyleChecker } from './StyleChecker.js';
import { SoftwareRenderer } from './SoftwareRenderer.js';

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

class Stage implements RasterOutput {
  private list: Command[] = [];

  private background = 0xff000000;

  private clipRect: Clip;

  private readonly style: Style;
  private readonly rules: StyleChecker;
  private readonly renderer: SoftwareRenderer;

  private viewX = 0;

  private viewY = 0;

  private open = false;

  private prepared = false;

  private bgLines: Uint32Array | null = null;

  private comp: CompositeState | null = null;

  private spans: Int32Array | null = null;

  // Something this frame needs the software renderer (see StageFrame.software).
  private software = false;

  // A copy of each output()'s picture, kept between frames.
  private readonly outputs = new WeakMap<RasterOutput, Image2d>();

  private dirty = true;

  // The maps tilemap() drew this frame (backgroundLayers).
  private layerMaps = new Set<TileMap>();

  // The size of the frame's first sprite (spriteSizes oneSize).
  private spriteSize: string | null = null;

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
    this.rules = new StyleChecker(this.style, width, height);
    this.renderer = new SoftwareRenderer(width, height);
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
    this.rules.begin(checkInt(frame, 'frame', 0, Number.MAX_SAFE_INTEGER));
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
    return [...this.rules.found.values()];
  }

  image(frame: ImageFrame, x: number, y: number, o: ImageOptions = {}): void {
    this.addImage(frame, x, y, o, true);
  }

  // image(); `checkDraw` false for text()'s glyphs, which the draws rule checked as text.
  private addImage(
    frame: ImageFrame,
    x: number,
    y: number,
    o: ImageOptions,
    checkDraw: boolean,
  ): void {
    const common = this.common(o);
    const sx = coord(x, 'x') - this.viewX,
      sy = coord(y, 'y') - this.viewY;
    const sprite = o.sprite ?? true;
    if (checkDraw && !this.rules.drawAllowed(sprite ? 'sprite' : 'image', sx, sy)) return;
    let angle = checkInt(o.angle ?? 0, 'angle', -COORD_LIMIT, COORD_LIMIT),
      scale = checkInt(o.scale ?? 256, 'scale', 1, 4096);
    const st = this.style;
    if (st.rotation && angle % 4096 !== 0) {
      this.rules.report('rotation', 'image drawn turned', sx, sy);
      if (st.rotation === 'enforce') angle = 0;
    }
    if (st.scale && scale !== 256) {
      this.rules.report('scale', `image drawn at scale ${scale}/256`, sx, sy);
      if (st.scale === 'enforce') scale = 256;
    }
    const ss = st.spriteSizes;
    if (ss && (o.sprite ?? true) && !ss.sizes.some(([w, h]) => w === frame.w && h === frame.h)) {
      const allowed = ss.sizes.map(([w, h]) => `${w}x${h}`).join(', ');
      this.rules.report(
        'spriteSizes',
        `a ${frame.w}x${frame.h} image (allowed: ${allowed})`,
        sx,
        sy,
      );
      if (ss.mode === 'enforce') return;
    }
    const size = `${frame.w}x${frame.h}`;
    if (ss?.oneSize && sprite && this.spriteSize !== null && this.spriteSize !== size) {
      this.rules.report(
        'spriteSizes',
        `a ${size} image; this frame's sprites are ${this.spriteSize}`,
        sx,
        sy,
      );
      if (ss.mode === 'enforce') return;
    }
    const img = frame.image;
    if (st.indexedArt && !(img instanceof IndexedImage && img.transparentZero)) {
      this.rules.report(
        'indexedArt',
        'an RGBA image, or an indexed one whose index 0 is opaque',
        sx,
        sy,
      );
      if (st.indexedArt === 'enforce') return;
    }
    const sa = st.spriteArea;
    if (sa && sprite && (sx < sa.left || sy < sa.top)) {
      this.rules.report(
        'spriteArea',
        `a sprite at (${sx}, ${sy}); sprites start at x ${sa.left}, y ${sa.top}`,
        sx,
        sy,
      );
      if (sa.mode === 'enforce') return;
    }
    let tint = o.tint === undefined ? undefined : color(o.tint);
    if (st.tint && tint !== undefined) {
      this.rules.report('tint', 'image drawn tinted', sx, sy);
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
      alpha: this.rules.alphaRule(alpha16(o.alpha), sx, sy),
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
      this.rules.report('rotation', 'tilemap drawn turned (affine)');
      drop ||= st.rotation === 'enforce';
    }
    if (st.scale && isScaled) {
      this.rules.report('scale', 'tilemap drawn scaled (affine)');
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
    if (!this.rules.allows('lineBackground', true)) return;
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
    const limit = this.rules.indexLimit(img.maxIndex(frame.sx, frame.sy, frame.w, frame.h), x, y);
    const sp = this.style.subPalettes;
    if (sp && (offset % sp.size !== 0 || offset >= sp.size * sp.count)) {
      this.rules.report(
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
      this.rules.allows('paletteLines', o.paletteLines) ? o.paletteLines : undefined,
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
      this.rules.report('tileSize', `${tileset.size}-pixel tiles (allowed: ${allowed})`);
    }
    this.check();
    if (!this.rules.drawAllowed('tilemap')) return;
    const ia = this.style.indexedArt,
      ti = tileset.image;
    if (ia && !(ti instanceof IndexedImage && ti.transparentZero)) {
      this.rules.report('indexedArt', 'an RGBA tileset, or an indexed one whose index 0 is opaque');
      if (ia === 'enforce') return;
    }
    const bl = this.style.backgroundLayers;
    if (bl && !this.layerMaps.has(map)) {
      if (this.layerMaps.size >= bl.limit) {
        this.rules.report('backgroundLayers', `more than ${bl.limit} tilemap layers in a frame`);
        if (bl.mode === 'enforce') return;
      }
      this.layerMaps.add(map);
    }
    const common = this.common(o);
    const lineScroll = this.rules.allows('lineScroll', o.lineScrollX || o.lineScrollY);
    const affine = this.rules.allows('affine', o.affine);
    const front =
      o.frontLayer === undefined || !this.rules.allows('frontLayer', true)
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
        this.rules.report(
          'subPalettes',
          `paletteSize ${size}; the style's runs are ${sp.size} colours`,
        );
        if (sp.mode === 'enforce') size = sp.size;
      }
      if (offset % sp.size !== 0 || offset >= sp.size * sp.count) {
        this.rules.report(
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
      this.rules.allows('paletteLines', o.paletteLines) ? o.paletteLines : undefined,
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
    if (!this.rules.drawAllowed('rect')) return;
    this.add({
      kind: 'rect',
      ...this.common(o),
      x: coord(x, 'x') - this.viewX,
      y: coord(y, 'y') - this.viewY,
      w: checkInt(w, 'width', 0, COORD_LIMIT),
      h: checkInt(h, 'height', 0, COORD_LIMIT),
      color: color(c),
      alpha: this.rules.alphaRule(alpha16(o.alpha), x - this.viewX, y - this.viewY),
    });
  }

  // From (x0, y0) to (x1, y1), both ends included.
  line(x0: number, y0: number, x1: number, y1: number, c: number, o: ShapeOptions = {}): void {
    this.check();
    if (!this.rules.drawAllowed('line')) return;
    this.add({
      kind: 'line',
      ...this.common(o),
      x0: coord(x0, 'x0') - this.viewX,
      y0: coord(y0, 'y0') - this.viewY,
      x1: coord(x1, 'x1') - this.viewX,
      y1: coord(y1, 'y1') - this.viewY,
      color: color(c),
      alpha: this.rules.alphaRule(alpha16(o.alpha), x0 - this.viewX, y0 - this.viewY),
    });
  }

  // Draws `text` with its top-left at (x, y); returns the width of its widest line.
  text(font: BitmapFont, text: string, x: number, y: number, o: TextOptions = {}): number {
    this.check();
    coord(x, 'x');
    coord(y, 'y');
    const draw = this.rules.drawAllowed('text', x - this.viewX, y - this.viewY);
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
      if (g && draw)
        this.addImage(
          g,
          cx,
          cy,
          { layer: o.layer, alpha: o.alpha, tint: o.tint, sprite: false },
          false,
        );
      cx += font.advance;
    }
    return Math.max(widest, cx - x);
  }

  // The picture as RGBA bytes. Draws the commands added since begin() once; later calls
  // without new commands return the same picture.
  render(): Uint8ClampedArray {
    if (!this.dirty) return this.renderer.bytes;
    this.dirty = false;
    const px = this.renderer.render(this.frame());
    if (this.rules.paletteMap) this.rules.palette(px);
    return this.renderer.bytes;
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
      composite: this.comp,
      windows: this.spans,
    };
  }

  // Once per frame: sorts the commands and applies the rules that need the whole list.
  private prepare(): void {
    if (this.prepared) return;
    this.prepared = true;
    this.open = false;
    this.list.sort((a, b) => a.layer - b.layer || a.seq - b.seq);
    this.rules.frame(this.list);
  }

  private check(): void {
    if (!this.open) throw new Error('call begin() at the start of each frame before drawing');
  }

  private common(o: LayerOption): Common {
    this.check();
    const { hidden, ...fields } = this.compositeFields(o);
    return {
      layer: checkInt(o.layer ?? 0, 'layer', -LAYER_LIMIT, LAYER_LIMIT),
      seq: this.list.length,
      clip: hidden ? { x0: 0, y0: 0, x1: 0, y1: 0 } : this.clipRect,
      ...fields,
    };
  }

  // The command's screen and effects after the effects rule; `hidden` when it is drawn on
  // the sub screen only and colour math is left out (then nothing of it shows).
  private compositeFields(
    o: LayerOption,
  ): Pick<Common, 'screen' | 'math' | 'mosaic' | 'window'> & { hidden: boolean } {
    const sc = o.screen ?? 'main';
    if (sc !== 'main' && sc !== 'sub' && sc !== 'both')
      throw new RangeError(`screen must be 'main', 'sub' or 'both', not ${String(sc)}`);
    let mosaic = checkInt(o.mosaic ?? 1, 'mosaic', 1, 16);
    let screen: 0 | 1 | 2 = sc === 'main' ? 0 : sc === 'sub' ? 1 : 2;
    let window = checkWindow(o.window, 'window');
    let math = !!o.math,
      hidden = false;
    if (!this.rules.allows('colorMath', math || screen !== 0)) {
      // Without colour math the sub screen does not show.
      math = false;
      hidden = screen === 1;
      screen = 0;
    }
    if (!this.rules.allows('mosaic', mosaic > 1)) mosaic = 1;
    if (!this.rules.allows('window', window)) window = null;
    if (screen !== 0 || mosaic > 1 || window) this.software = true;
    return { screen, math, mosaic, window, hidden };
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
    if (!this.rules.allows('colorMath', math)) math = null;
    if (!this.rules.allows('brightness', brightness)) brightness = null;
    if (!this.rules.allows('window', clip || (math && prevent))) clip = prevent = 0;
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

  private add(c: Command): void {
    this.list.push(c);
    this.dirty = true;
  }
}

export {
  Stage,
  Affine,
  CompositeOptions,
  WindowSpan,
  WindowMode,
  ImageOptions,
  TextOptions,
  OutputOptions,
  ShapeOptions,
  TilemapOptions,
};
export {
  StageFrame,
  Command as DrawCommand,
  ImageCommand,
  TilemapCommand,
  RectCommand,
  LineCommand,
  Clip,
  lutFor,
  PaletteLines,
  paletteLines,
  WindowUse,
  RowColors,
  turnedBox,
  visibleCells,
  STAGE_MAX_WIDTH,
  STAGE_MAX_HEIGHT,
} from './StageFrame.js';
export { linePoints, colorsAt } from './SoftwareRenderer.js';
