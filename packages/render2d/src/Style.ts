// Style rules: a Stage can follow a retro console's look without its machinery. Each rule
// is off (left out), 'check' (draw as asked, but report what breaks the rule) or 'enforce'
// (the Stage applies the rule). Reports come from `stage.violations` after render, one
// entry per broken rule, for tests ("no violations in strict mode") and debug overlays
// (`styleReport`).
//
// render2d knows no console: the presets live with their consoles (STYLE_NES,
// STYLE_NES_LOOSE, STYLE_NES_STRICT and NES_COLORS in @rosie-engine/nes/render2d;
// STYLE_SNES and STYLE_SNES_STRICT in @rosie-engine/snes/render2d). STYLE_FREE is here.
//
//   resolution      the Stage's size: `width` and `height` (leave one out to allow any,
//                   e.g. height 240 at any width for a wide picture), and/or `sizes`, a
//                   list of [width, height]; a size that matches either is allowed.
//                   check: reported every frame; enforce: the constructor refuses
//                   another size.
//   palette         the finished picture's colours: a list of RGBA colours (alpha ignored)
//                   or 'bgr555' (5 bits per channel). enforce: each pixel becomes the
//                   nearest colour (squared RGB distance; ties go to the earlier colour).
//   rotation, scale image angle / scale. enforce: drawn unturned / at 1x.
//   alpha           the alpha option of image, text, rect and line: allowed values of
//                   0..16. enforce: the nearest allowed value (ties go to the larger).
//                   Pixel alpha inside images is a build-time check (AssetSpec style).
//   spritesPerLine  images on one picture row (text glyphs and images drawn with
//                   sprite: false are not counted). The front-most images count first.
//                   enforce: rows past the limit are not drawn for the images behind;
//                   with flicker, the order rotates with begin's frame so every image
//                   shows some of the time.
//   tileSize        tilemap tile sizes. enforce: tilemap() refuses other sizes.
//   colorsPerTile   indexed art (IndexedImage): the indices a sprite frame or a tile may
//                   use, 0 included (NES: 4, a SNES 4bpp tile: 16). enforce: an index
//                   past the limit wraps (index mod limit), as if the extra bits were not
//                   there.
//   subPalettes     indexed art: the palette is `count` runs of `size` colours and a draw
//                   picks one run (an image's paletteOffset, a tilemap's paletteOffset plus
//                   each cell's palette number times paletteSize). enforce: an offset is
//                   rounded down to a run and wraps past the last; a cell's palette number
//                   wraps past `count`.
//
// Hardware limits past the look (STYLE_NES_STRICT and STYLE_SNES_STRICT use them):
//
//   spritesPerFrame images on the picture (images drawn with sprite: false and text are
//                   not counted; the front-most count first). enforce: the images behind
//                   the limit are not drawn.
//   spriteSizes     the [width, height] an image (sprite: true) may have, as on hardware
//                   where a bigger character is several sprites. enforce: other sizes are
//                   not drawn.
//   tileCount       different tiles of one tileset the tilemaps show in a frame (the tiles
//                   that fit in video memory). Only 'check': which tiles to leave out is
//                   the game's choice.
//   paletteBlock    tilemap cells in one block of size x size pixels (from the map's
//                   corner) share a palette number, as the NES's 16x16 attribute areas.
//                   The block's first non-empty cell, row by row, sets it; empty cells do
//                   not count. Indexed tilesets only. enforce: other cells draw with the
//                   block's palette.
//   backgroundLayers different maps the tilemaps draw in a frame: drawing one map again
//                   (on another screen, with another clip, with a frontLayer) is the same
//                   layer. enforce: maps past the limit are not drawn.
//   effects         the effects a frame may use, from StyleEffect: lineScroll
//                   (lineScrollX/Y), paletteLines, lineBackground, affine (and
//                   affineLines), colorMath (math, a screen other than main, composite's
//                   math), brightness, mosaic, window (a command's window, composite's
//                   colorWindow), frontLayer (a tilemap's front cells), tileFlip (cells
//                   with flip bits). enforce: the effect is left out (a sub-screen-only
//                   command then does not show; flipped cells draw unflipped).
//   draws           the kinds of draw a frame may use, from StyleDraw: tilemap, sprite
//                   (image), image (sprite: false, output), text, rect, line. enforce:
//                   others are not drawn.
//   indexedArt      images and tilesets must be IndexedImage with index 0 transparent.
//                   enforce: others are not drawn.
//   tint            the tint option. enforce: drawn untinted.
//   spriteArea      sprites (images, sprite: true) must start at x >= left and
//                   y >= top (the NES: X 0..255, nothing on row 0). enforce: others are
//                   not drawn.
//   onePalette      every indexed draw in a frame uses the same colours (the console's
//                   one palette memory). Only 'check'.
//   paletteRanges   the colour indices tilemaps and sprites may reach, [first, last]
//                   (the NES: tiles 0..15, sprites 16..31). Only 'check'.
//   scrollPlane     a tilemap's cells that show must fit a width x height plane: two
//                   cells the picture shows at the same place in the plane (world
//                   position modulo its size) must be the same tile, and with `block`
//                   each block x block area of the plane takes one palette number
//                   (non-empty cells). Only 'check'.
//   clip            a draw's clip is the whole picture or all of it right of one of
//                   `lefts`, and all tilemaps (all images) of a frame use the same one.
//                   Only 'check'.
//   spriteSizes.oneSize: all sprites of a frame have one size, set by the first drawn.
//   tileCount.countEmpty: an empty cell that shows counts as a tile (it needs one).
//
// colorsPerSprite for RGBA images is a build-time rule only (AssetSpec style): checking
// colours of transformed, tinted images at run time would say little about the art.
// Indexed art is checked at run time by colorsPerTile, since the indices are the art.
// On the NES index 0 of every sub-palette shows the shared backdrop: with
// transparentZero images (the default) and the Stage's background as the backdrop, that
// is what a Stage draws.
//
// Coordinates are always whole pixels, so there is no pixelSnap rule.
type RuleMode = 'check' | 'enforce';
type StyleEffect =
  | 'lineScroll'
  | 'paletteLines'
  | 'lineBackground'
  | 'affine'
  | 'colorMath'
  | 'brightness'
  | 'mosaic'
  | 'window'
  | 'frontLayer'
  | 'tileFlip';
type StyleDraw = 'tilemap' | 'sprite' | 'image' | 'text' | 'rect' | 'line';
const STYLE_DRAWS: readonly StyleDraw[] = ['tilemap', 'sprite', 'image', 'text', 'rect', 'line'];
const STYLE_EFFECTS: readonly StyleEffect[] = [
  'lineScroll',
  'paletteLines',
  'lineBackground',
  'affine',
  'colorMath',
  'brightness',
  'mosaic',
  'window',
  'frontLayer',
  'tileFlip',
];
type Style = {
  resolution?: {
    mode: RuleMode;
    width?: number;
    height?: number;
    sizes?: readonly (readonly [number, number])[];
  };
  palette?: { mode: RuleMode; colors: readonly number[] | 'bgr555' };
  rotation?: RuleMode;
  scale?: RuleMode;
  alpha?: { mode: RuleMode; levels: readonly number[] };
  spritesPerLine?: { mode: RuleMode; limit: number; flicker?: boolean };
  tileSize?: { mode: RuleMode; sizes: readonly number[] };
  colorsPerTile?: { mode: RuleMode; limit: number };
  subPalettes?: { mode: RuleMode; count: number; size: number };
  spritesPerFrame?: { mode: RuleMode; limit: number };
  spriteSizes?: {
    mode: RuleMode;
    sizes: readonly (readonly [number, number])[];
    oneSize?: boolean;
  };
  tileCount?: { mode: 'check'; limit: number; countEmpty?: boolean };
  paletteBlock?: { mode: RuleMode; size: number };
  backgroundLayers?: { mode: RuleMode; limit: number };
  effects?: { mode: RuleMode; allowed: readonly StyleEffect[] };
  draws?: { mode: RuleMode; allowed: readonly StyleDraw[] };
  indexedArt?: RuleMode;
  tint?: RuleMode;
  spriteArea?: { mode: RuleMode; left: number; top: number };
  onePalette?: 'check';
  paletteRanges?: {
    mode: 'check';
    tilemap?: readonly [number, number];
    sprite?: readonly [number, number];
  };
  scrollPlane?: { mode: 'check'; width: number; height: number; block?: number };
  clip?: { mode: 'check'; lefts: readonly number[] };
};
type StyleRuleName = keyof Style;

// One broken rule in a frame: how many times (pixels, rows or commands, as the message
// says) and the first case.
type StyleViolation = {
  rule: StyleRuleName;
  count: number;
  message: string;
  x?: number;
  y?: number;
};

const STYLE_FREE: Style = {};

// The same rules, reporting instead of applying: to see what a style would change.
function checkOnly(style: Style): Style {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(style) as [string, unknown][]) {
    if (v === undefined) continue;
    out[k] = typeof v === 'string' ? 'check' : { ...(v as object), mode: 'check' };
  }
  return out as Style;
}

// Lines for a debug overlay (DebugOverlay's `extra`): one per broken rule.
function styleReport(violations: readonly StyleViolation[]): string[] {
  return violations.map((v) => `style ${v.rule} ×${v.count}: ${v.message}`);
}

const hex = (c: number) =>
  '#' +
  [c & 255, (c >>> 8) & 255, (c >>> 16) & 255].map((v) => v.toString(16).padStart(2, '0')).join('');

function to555(v: number): number {
  const q = ((v * 31 + 127) / 255) | 0;
  return (q << 3) | (q >> 2);
}

// Colour mapping for the palette rule, cached per colour (the cache is dropped when it
// grows past 65536 entries).
class PaletteMap {
  private readonly cache = new Map<number, number>();
  private readonly colors: number[] | null;
  constructor(colors: readonly number[] | 'bgr555') {
    if (colors === 'bgr555') this.colors = null;
    else {
      if (colors.length === 0) throw new RangeError('style palette needs at least one colour');
      this.colors = colors.map((c, i) => {
        if (!Number.isInteger(c) || c < 0 || c > 0xffffffff)
          throw new RangeError(`style palette colour ${i} is not an RGBA integer`);
        return (c | 0xff000000) >>> 0;
      });
    }
  }
  // The allowed colour nearest to c (opaque).
  map(c: number): number {
    const hit = this.cache.get(c);
    if (hit !== undefined) return hit;
    const r = c & 255,
      g = (c >>> 8) & 255,
      b = (c >>> 16) & 255;
    let best: number;
    if (this.colors === null)
      best = (to555(r) | (to555(g) << 8) | (to555(b) << 16) | 0xff000000) >>> 0;
    else {
      best = this.colors[0]!;
      let bd = Infinity;
      for (const p of this.colors) {
        const dr = (p & 255) - r,
          dg = ((p >>> 8) & 255) - g,
          db = ((p >>> 16) & 255) - b,
          d = dr * dr + dg * dg + db * db;
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
    }
    if (this.cache.size >= 65536) this.cache.clear();
    this.cache.set(c, best);
    return best;
  }
}

// The rule names a style may have.
const STYLE_RULE_NAMES: readonly string[] = [
  'resolution',
  'palette',
  'rotation',
  'scale',
  'alpha',
  'spritesPerLine',
  'tileSize',
  'colorsPerTile',
  'subPalettes',
  'spritesPerFrame',
  'spriteSizes',
  'tileCount',
  'paletteBlock',
  'backgroundLayers',
  'effects',
  'draws',
  'indexedArt',
  'tint',
  'spriteArea',
  'onePalette',
  'paletteRanges',
  'scrollPlane',
  'clip',
];

// Throws unless a rule's mode is 'check' or 'enforce'.
function checkMode(m: unknown, name: string): void {
  if (m !== 'check' && m !== 'enforce')
    throw new RangeError(`style ${name} must be 'check' or 'enforce', not ${String(m)}`);
}

// Throws unless a check-only rule's mode is 'check'.
function checkOnlyMode(m: unknown, name: string): void {
  if (m !== 'check') throw new RangeError(`style ${name} can only be 'check', not ${String(m)}`);
}

// Throws unless a is a non-empty list of integers from lo to hi.
function checkInts(a: readonly number[], name: string, lo: number, hi: number): void {
  if (!Array.isArray(a) || a.length === 0) throw new RangeError(`style ${name} needs a list`);
  for (const v of a)
    if (!Number.isInteger(v) || v < lo || v > hi)
      throw new RangeError(`style ${name} values must be integers ${lo}..${hi}, not ${v}`);
}

// Throws unless sizes is a non-empty list of [width, height] pairs, each 1..4096.
function checkSizePairs(
  sizes: readonly (readonly [number, number])[],
  name: string,
  intsName: string,
): void {
  if (!Array.isArray(sizes) || sizes.length === 0)
    throw new RangeError(`style ${name} needs a list`);
  for (const sz of sizes) {
    if (!Array.isArray(sz) || sz.length !== 2)
      throw new RangeError(`style ${name} entries are [width, height]`);
    checkInts(sz, intsName, 1, 4096);
  }
}

// Throws on a rule name the style does not know.
function checkRuleNames(style: Style): void {
  for (const k of Object.keys(style))
    if (!STYLE_RULE_NAMES.includes(k)) throw new RangeError(`unknown style rule "${k}"`);
}

// Validates the picture rules: resolution, palette, rotation, scale and alpha.
function checkPictureRules(style: Style): void {
  if (style.resolution) {
    const r = style.resolution;
    checkMode(r.mode, 'resolution');
    if (r.width === undefined && r.height === undefined && r.sizes === undefined)
      throw new RangeError('style resolution needs a width, a height or sizes');
    if (r.width !== undefined) checkInts([r.width], 'resolution width', 1, 4096);
    if (r.height !== undefined) checkInts([r.height], 'resolution height', 1, 4096);
    if (r.sizes !== undefined) checkSizePairs(r.sizes, 'resolution sizes', 'resolution sizes');
  }
  if (style.palette) checkMode(style.palette.mode, 'palette');
  if (style.rotation) checkMode(style.rotation, 'rotation');
  if (style.scale) checkMode(style.scale, 'scale');
  if (style.alpha) {
    checkMode(style.alpha.mode, 'alpha');
    checkInts(style.alpha.levels, 'alpha levels', 0, 16);
  }
}

// Validates the sprite and tile limits, from spritesPerLine to backgroundLayers.
function checkLimitRules(style: Style): void {
  if (style.spritesPerLine) {
    checkMode(style.spritesPerLine.mode, 'spritesPerLine');
    checkInts([style.spritesPerLine.limit], 'spritesPerLine limit', 1, 4096);
  }
  if (style.tileSize) {
    checkMode(style.tileSize.mode, 'tileSize');
    checkInts(style.tileSize.sizes, 'tileSize sizes', 1, 4096);
  }
  if (style.colorsPerTile) {
    checkMode(style.colorsPerTile.mode, 'colorsPerTile');
    checkInts([style.colorsPerTile.limit], 'colorsPerTile limit', 1, 256);
  }
  if (style.subPalettes) {
    checkMode(style.subPalettes.mode, 'subPalettes');
    checkInts([style.subPalettes.size], 'subPalettes size', 1, 256);
    checkInts([style.subPalettes.count], 'subPalettes count', 1, 256);
    if (style.subPalettes.size * style.subPalettes.count > 256)
      throw new RangeError('style subPalettes: count x size is more than 256 colours');
  }
  if (style.spritesPerFrame) {
    checkMode(style.spritesPerFrame.mode, 'spritesPerFrame');
    checkInts([style.spritesPerFrame.limit], 'spritesPerFrame limit', 1, 65536);
  }
  if (style.spriteSizes) {
    checkMode(style.spriteSizes.mode, 'spriteSizes');
    checkSizePairs(style.spriteSizes.sizes, 'spriteSizes', 'spriteSizes sizes');
  }
  if (style.tileCount) {
    checkOnlyMode(style.tileCount.mode, 'tileCount');
    checkInts([style.tileCount.limit], 'tileCount limit', 1, 65536);
  }
  if (style.paletteBlock) {
    checkMode(style.paletteBlock.mode, 'paletteBlock');
    checkInts([style.paletteBlock.size], 'paletteBlock size', 1, 4096);
  }
  if (style.backgroundLayers) {
    checkMode(style.backgroundLayers.mode, 'backgroundLayers');
    checkInts([style.backgroundLayers.limit], 'backgroundLayers limit', 1, 4096);
  }
}

// Validates the drawing rules: effects, draws, indexedArt, tint and spriteArea.
function checkDrawingRules(style: Style): void {
  if (style.effects) {
    checkMode(style.effects.mode, 'effects');
    if (!Array.isArray(style.effects.allowed))
      throw new RangeError('style effects needs a list (it may be empty)');
    for (const e of style.effects.allowed)
      if (!STYLE_EFFECTS.includes(e))
        throw new RangeError(`unknown style effect "${String(e)}" (${STYLE_EFFECTS.join(', ')})`);
  }
  if (style.draws) {
    checkMode(style.draws.mode, 'draws');
    if (!Array.isArray(style.draws.allowed))
      throw new RangeError('style draws needs a list (it may be empty)');
    for (const d of style.draws.allowed)
      if (!STYLE_DRAWS.includes(d))
        throw new RangeError(`unknown style draw "${String(d)}" (${STYLE_DRAWS.join(', ')})`);
  }
  if (style.indexedArt) checkMode(style.indexedArt, 'indexedArt');
  if (style.tint) checkMode(style.tint, 'tint');
  if (style.spriteArea) {
    const a = style.spriteArea;
    checkMode(a.mode, 'spriteArea');
    checkInts([a.left, a.top], 'spriteArea left and top', -4096, 4096);
  }
}

// Validates the check-only console rules: onePalette, paletteRanges, scrollPlane and clip.
function checkConsoleRules(style: Style): void {
  if (style.onePalette) checkOnlyMode(style.onePalette, 'onePalette');
  if (style.paletteRanges) {
    const r = style.paletteRanges;
    checkOnlyMode(r.mode, 'paletteRanges');
    for (const k of ['tilemap', 'sprite'] as const) {
      const v = r[k];
      if (v === undefined) continue;
      if (!Array.isArray(v) || v.length !== 2)
        throw new RangeError(`style paletteRanges ${k} is [first, last]`);
      checkInts(v, `paletteRanges ${k}`, 0, 255);
      if (v[0] > v[1]) throw new RangeError(`style paletteRanges ${k}: first is past last`);
    }
  }
  if (style.scrollPlane) {
    const r = style.scrollPlane;
    checkOnlyMode(r.mode, 'scrollPlane');
    checkInts([r.width, r.height], 'scrollPlane size', 1, 65536);
    if (r.block !== undefined) checkInts([r.block], 'scrollPlane block', 1, 4096);
  }
  if (style.clip) {
    checkOnlyMode(style.clip.mode, 'clip');
    checkInts(style.clip.lefts, 'clip lefts', 0, 4096);
  }
}

// Validates a style and returns it, so bad rules fail when the Stage is made.
// Each group throws on its first bad rule, in the order the rules are listed.
function checkStyleRules(style: Style): Style {
  checkRuleNames(style);
  checkPictureRules(style);
  checkLimitRules(style);
  checkDrawingRules(style);
  checkConsoleRules(style);
  return style;
}

// Whether a picture size keeps to a resolution rule, and the sizes it allows, in words.
function resolutionAllows(r: NonNullable<Style['resolution']>, w: number, h: number): boolean {
  if (r.sizes?.some(([sw, sh]) => sw === w && sh === h)) return true;
  if (r.width === undefined && r.height === undefined) return false;
  return (r.width === undefined || r.width === w) && (r.height === undefined || r.height === h);
}
function resolutionText(r: NonNullable<Style['resolution']>): string {
  const out = (r.sizes ?? []).map(([w, h]) => `${w}x${h}`);
  if (r.width !== undefined && r.height !== undefined) out.push(`${r.width}x${r.height}`);
  else if (r.width !== undefined) out.push(`width ${r.width}`);
  else if (r.height !== undefined) out.push(`height ${r.height}`);
  return out.join(' or ');
}

// The allowed level nearest to a (ties go to the larger).
function nearestLevel(levels: readonly number[], a: number): number {
  let best = levels[0]!;
  for (const l of levels) {
    const d = Math.abs(l - a),
      bd = Math.abs(best - a);
    if (d < bd || (d === bd && l > best)) best = l;
  }
  return best;
}

export {
  RuleMode,
  Style,
  StyleRuleName,
  StyleViolation,
  STYLE_FREE,
  StyleEffect,
  STYLE_EFFECTS,
  StyleDraw,
  STYLE_DRAWS,
  checkOnly,
  styleReport,
  PaletteMap,
  checkStyleRules,
  resolutionAllows,
  resolutionText,
  nearestLevel,
  hex,
};
