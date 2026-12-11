// The frame a Stage hands to a backend (Stage.frame()): the contract between the Stage,
// which takes the drawing calls and applies the style rules, and whatever draws the
// picture (SoftwareRenderer, StageGl, or another backend). See StageFrame below.
import { fixedCos, fixedSin } from '@rosie-engine/core';
import { ImageFrame, Tileset, TileMap, checkInt, TILE_FRONT } from './Image2d.js';

const STAGE_MAX_WIDTH = 1280;

const STAGE_MAX_HEIGHT = 720;

type WindowUse = {
  w1?: 'inside' | 'outside';
  w2?: 'inside' | 'outside';
  logic?: 'or' | 'and' | 'xor' | 'xnor';
};

// A checked WindowUse: 0 off, 1 inside, 2 outside; logic 0 or, 1 and, 2 xor, 3 xnor.
type Win = { w1: number; w2: number; logic: number };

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

// The frame a backend draws, from Stage.frame(). The contract:
// - The Stage has already applied every style rule except `palette` (rows dropped by the
//   sprite limits are in ImageCommand.skip, cells moved by paletteBlock or tileFlip are in
//   the map, enforced levels are in alpha), so a backend draws exactly what it is given.
// - `commands` are in drawing order (back to front). Each is clipped to its `clip`
//   (screen coordinates; empty means not drawn) and drawn on the main screen (screen 0),
//   the sub screen (1) or both (2). A backend that draws the sub screen, windows, mosaic
//   or colour math itself may; otherwise `software` is true whenever a frame uses them, or
//   anything else a GPU does not draw exactly, and the backend shows Stage.render()'s
//   picture instead (SoftwareRenderer, which draws every field).
// - `palette`: the colours the finished picture is mapped to (enforced palette rule), or
//   null. `composite` and `windows` are the frame's composite() and windowSpans() state.
// - The frame and its commands belong to the Stage: read them before the next begin().
//   Images and tile maps are shared, not copied; ImageCommand.live marks pixels that
//   changed this frame (stage.output), so a cached upload is stale.
type StageFrame = {
  width: number;
  height: number;
  // The colour under everything, opaque.
  background: number;
  commands: readonly Command[];
  palette: readonly number[] | 'bgr555' | null;
  // One background colour per row (lineBackground), or null.
  backgroundLines: Uint32Array | null;
  software: boolean;
  composite: CompositeState | null;
  // Two column spans per row, [w1 left, w1 right, w2 left, w2 right], or null.
  windows: Int32Array | null;
};

// Each channel of t scaled by the tint's (255 = unchanged); t's alpha is kept.
function tinted(t: number, tint: number): number {
  const r = ((t & 255) * ((tint & 255) + 1)) >>> 8,
    g = (((t >>> 8) & 255) * (((tint >>> 8) & 255) + 1)) >>> 8,
    b = (((t >>> 16) & 255) * (((tint >>> 16) & 255) + 1)) >>> 8;
  return (r | (g << 8) | (b << 16) | (t & 0xff000000)) >>> 0;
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

const color = (v: number) => checkInt(v, 'color', 0, 0xffffffff);

// The cells a tilemap command (not affine) shows, exactly: row by row inside its clip, one
// call per run of columns that shows one cell. (cx, cy) is the cell's place in the scrolled
// plane before wrapping, so callers can fold it into a plane of their own size; `cell` is
// its index in the map after wrapping, or -1 where the command shows nothing (outside the
// map, or a cell its frontLayer half leaves out); `x` is the run's first column on row y.
function visibleCells(
  c: TilemapCommand,
  visit: (cell: number, cx: number, cy: number, x: number, y: number) => void,
): void {
  const clip = c.clip,
    size = c.tileset.size;
  if (c.affine || clip.x0 >= clip.x1 || clip.y0 >= clip.y1) return;
  const { width: mw, height: mh, attrs } = c.map;
  const mod = (v: number, m: number) => ((v % m) + m) % m;
  for (let y = clip.y0; y < clip.y1; y++) {
    const sx = c.scrollX + (c.lineX ? c.lineX[y]! : 0),
      sy = c.scrollY + (c.lineY ? c.lineY[y]! : 0);
    const cy = Math.floor((sy + y) / size),
      my = c.wrapY ? mod(cy, mh) : cy;
    for (let x = clip.x0; x < clip.x1;) {
      const wx = sx + x,
        cx = Math.floor(wx / size),
        mx = c.wrapX ? mod(cx, mw) : cx;
      let cell = mx >= 0 && my >= 0 && mx < mw && my < mh ? my * mw + mx : -1;
      if (cell >= 0 && c.cells) {
        const front = (attrs[cell]! & TILE_FRONT) !== 0;
        if (front !== (c.cells === 2)) cell = -1;
      }
      visit(cell, cx, cy, x, y);
      x += size - mod(wx, size);
    }
  }
}

export {
  visibleCells,
  STAGE_MAX_WIDTH,
  STAGE_MAX_HEIGHT,
  covers,
  emptySpans,
  EMPTY_SPANS,
  PaletteLines,
  paletteLines,
  tinted,
  lutCache,
  lutFor,
  turnedBox,
  color,
};
export type {
  WindowUse,
  Win,
  CompositeState,
  RowColors,
  Clip,
  Common,
  ImageCommand,
  TilemapCommand,
  RectCommand,
  LineCommand,
  Command,
  StageFrame,
};
