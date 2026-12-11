// Style rules: a Stage can follow a retro console's look without its machinery. Each rule
// is off (left out), 'check' (draw as asked, but report what breaks the rule) or 'enforce'
// (the Stage applies the rule). Reports come from `stage.violations` after render, one
// entry per broken rule, for tests ("no violations in strict mode") and debug overlays
// (`styleReport`).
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

// The NES system palette: 64 entries as commonly used by emulators, RGBA, opaque.
const NES_COLORS: readonly number[] = (
  '7C7C7C 0000FC 0000BC 4428BC 940084 A80020 A81000 881400 503000 007800 006800 005800 004058 000000 000000 000000 ' +
  'BCBCBC 0078F8 0058F8 6844FC D800CC E40058 F83800 E45C10 AC7C00 00B800 00A800 00A844 008888 000000 000000 000000 ' +
  'F8F8F8 3CBCFC 6888FC 9878F8 F878F8 F85898 F87858 FCA044 F8B800 B8F818 58D854 58F898 00E8D8 787878 000000 000000 ' +
  'FCFCFC A4E4FC B8B8F8 D8B8F8 F8B8F8 F8A4C0 F0D0B0 FCE0A8 F8D878 D8F878 B8F8B8 B8F8D8 00FCFC F8D8F8 000000 000000'
)
  .split(' ')
  .map((h) => {
    const n = parseInt(h, 16);
    return ((n >> 16) | (n & 0xff00) | ((n & 255) << 16) | 0xff000000) >>> 0;
  });

const STYLE_FREE: Style = {};
const STYLE_NES: Style = {
  resolution: { mode: 'enforce', width: 256, height: 240 },
  palette: { mode: 'enforce', colors: NES_COLORS },
  rotation: 'enforce',
  scale: 'enforce',
  alpha: { mode: 'enforce', levels: [0, 16] },
  spritesPerLine: { mode: 'enforce', limit: 8 },
  tileSize: { mode: 'enforce', sizes: [8] },
  // Backgrounds use runs 0-3, sprites 4-7 (palette RAM 0x3F00 and 0x3F10).
  colorsPerTile: { mode: 'enforce', limit: 4 },
  subPalettes: { mode: 'enforce', count: 8, size: 4 },
};
// The NES look (palette, 240 rows, tiles) without its limits on effects and sprites, at
// any width (wide pictures welcome).
const STYLE_NES_LOOSE: Style = {
  resolution: { mode: 'enforce', height: 240 },
  palette: STYLE_NES.palette,
  tileSize: STYLE_NES.tileSize,
};
// STYLE_NES with the hardware limits past the look: only tiles and sprites, indexed art,
// 64 sprites all 8x8 or all 8x16 (draw bigger characters from several images) from row 1
// and X 0..255, 256 background tiles (an empty one included), 16x16 attribute areas on a
// 512x480 plane, one background without flips or priority, one 32-colour palette
// (tiles 0..15, sprites 16..31), only scroll splits, and only the left-8 mask as a clip.
// A frame with no violations converts to the NES's picture unit (stageToNes in
// @rosie-engine/nes) and draws the same there.
const STYLE_NES_STRICT: Style = {
  ...STYLE_NES,
  spritesPerFrame: { mode: 'enforce', limit: 64 },
  spriteSizes: {
    mode: 'enforce',
    sizes: [
      [8, 8],
      [8, 16],
    ],
    oneSize: true,
  },
  tileCount: { mode: 'check', limit: 256, countEmpty: true },
  paletteBlock: { mode: 'enforce', size: 16 },
  backgroundLayers: { mode: 'enforce', limit: 1 },
  effects: { mode: 'enforce', allowed: ['lineScroll'] },
  draws: { mode: 'enforce', allowed: ['tilemap', 'sprite'] },
  indexedArt: 'enforce',
  tint: 'enforce',
  spriteArea: { mode: 'enforce', left: 0, top: 1 },
  onePalette: 'check',
  paletteRanges: { mode: 'check', tilemap: [0, 15], sprite: [16, 31] },
  scrollPlane: { mode: 'check', width: 512, height: 480, block: 16 },
  clip: { mode: 'check', lefts: [0, 8] },
};
const STYLE_SNES: Style = {
  // 224 rows, or 239 with the SNES's overscan setting.
  resolution: {
    mode: 'enforce',
    sizes: [
      [256, 224],
      [256, 239],
    ],
  },
  palette: { mode: 'enforce', colors: 'bgr555' },
  alpha: { mode: 'enforce', levels: [0, 8, 16] },
  spritesPerLine: { mode: 'enforce', limit: 32 },
  tileSize: { mode: 'enforce', sizes: [8, 16] },
  // 4bpp art: backgrounds use runs 0-7, sprites 8-15 (CGRAM 0-127 and 128-255).
  colorsPerTile: { mode: 'enforce', limit: 16 },
  subPalettes: { mode: 'enforce', count: 16, size: 16 },
};

// STYLE_SNES with the hardware limits past the look: 128 sprites in the sizes OBSEL offers
// (a frame uses two of them), 1024 tiles per tileset (a 10-bit tile number), four
// backgrounds. Every effect is allowed.
const STYLE_SNES_STRICT: Style = {
  ...STYLE_SNES,
  spritesPerFrame: { mode: 'enforce', limit: 128 },
  spriteSizes: {
    mode: 'enforce',
    sizes: [
      [8, 8],
      [16, 16],
      [32, 32],
      [64, 64],
      [16, 32],
      [32, 64],
    ],
  },
  tileCount: { mode: 'check', limit: 1024 },
  backgroundLayers: { mode: 'enforce', limit: 4 },
};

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

// Validates a style and returns it, so bad rules fail when the Stage is made.
function checkStyleRules(style: Style): Style {
  const mode = (m: unknown, name: string) => {
    if (m !== 'check' && m !== 'enforce')
      throw new RangeError(`style ${name} must be 'check' or 'enforce', not ${String(m)}`);
  };
  const ints = (a: readonly number[], name: string, lo: number, hi: number) => {
    if (!Array.isArray(a) || a.length === 0) throw new RangeError(`style ${name} needs a list`);
    for (const v of a)
      if (!Number.isInteger(v) || v < lo || v > hi)
        throw new RangeError(`style ${name} values must be integers ${lo}..${hi}, not ${v}`);
  };
  for (const k of Object.keys(style))
    if (
      ![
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
      ].includes(k)
    )
      throw new RangeError(`unknown style rule "${k}"`);
  if (style.resolution) {
    const r = style.resolution;
    mode(r.mode, 'resolution');
    if (r.width === undefined && r.height === undefined && r.sizes === undefined)
      throw new RangeError('style resolution needs a width, a height or sizes');
    if (r.width !== undefined) ints([r.width], 'resolution width', 1, 4096);
    if (r.height !== undefined) ints([r.height], 'resolution height', 1, 4096);
    if (r.sizes !== undefined) {
      if (!Array.isArray(r.sizes) || r.sizes.length === 0)
        throw new RangeError('style resolution sizes needs a list');
      for (const sz of r.sizes) {
        if (!Array.isArray(sz) || sz.length !== 2)
          throw new RangeError('style resolution sizes entries are [width, height]');
        ints(sz, 'resolution sizes', 1, 4096);
      }
    }
  }
  if (style.palette) mode(style.palette.mode, 'palette');
  if (style.rotation) mode(style.rotation, 'rotation');
  if (style.scale) mode(style.scale, 'scale');
  if (style.alpha) {
    mode(style.alpha.mode, 'alpha');
    ints(style.alpha.levels, 'alpha levels', 0, 16);
  }
  if (style.spritesPerLine) {
    mode(style.spritesPerLine.mode, 'spritesPerLine');
    ints([style.spritesPerLine.limit], 'spritesPerLine limit', 1, 4096);
  }
  if (style.tileSize) {
    mode(style.tileSize.mode, 'tileSize');
    ints(style.tileSize.sizes, 'tileSize sizes', 1, 4096);
  }
  if (style.colorsPerTile) {
    mode(style.colorsPerTile.mode, 'colorsPerTile');
    ints([style.colorsPerTile.limit], 'colorsPerTile limit', 1, 256);
  }
  if (style.subPalettes) {
    mode(style.subPalettes.mode, 'subPalettes');
    ints([style.subPalettes.size], 'subPalettes size', 1, 256);
    ints([style.subPalettes.count], 'subPalettes count', 1, 256);
    if (style.subPalettes.size * style.subPalettes.count > 256)
      throw new RangeError('style subPalettes: count x size is more than 256 colours');
  }
  if (style.spritesPerFrame) {
    mode(style.spritesPerFrame.mode, 'spritesPerFrame');
    ints([style.spritesPerFrame.limit], 'spritesPerFrame limit', 1, 65536);
  }
  if (style.spriteSizes) {
    mode(style.spriteSizes.mode, 'spriteSizes');
    const sizes = style.spriteSizes.sizes;
    if (!Array.isArray(sizes) || sizes.length === 0)
      throw new RangeError('style spriteSizes needs a list');
    for (const sz of sizes) {
      if (!Array.isArray(sz) || sz.length !== 2)
        throw new RangeError('style spriteSizes entries are [width, height]');
      ints(sz, 'spriteSizes sizes', 1, 4096);
    }
  }
  if (style.tileCount) {
    if (style.tileCount.mode !== 'check')
      throw new RangeError(
        `style tileCount can only be 'check', not ${String(style.tileCount.mode)}`,
      );
    ints([style.tileCount.limit], 'tileCount limit', 1, 65536);
  }
  if (style.paletteBlock) {
    mode(style.paletteBlock.mode, 'paletteBlock');
    ints([style.paletteBlock.size], 'paletteBlock size', 1, 4096);
  }
  if (style.backgroundLayers) {
    mode(style.backgroundLayers.mode, 'backgroundLayers');
    ints([style.backgroundLayers.limit], 'backgroundLayers limit', 1, 4096);
  }
  if (style.effects) {
    mode(style.effects.mode, 'effects');
    if (!Array.isArray(style.effects.allowed))
      throw new RangeError('style effects needs a list (it may be empty)');
    for (const e of style.effects.allowed)
      if (!STYLE_EFFECTS.includes(e))
        throw new RangeError(`unknown style effect "${String(e)}" (${STYLE_EFFECTS.join(', ')})`);
  }
  const checkOnlyRule = (m: unknown, name: string) => {
    if (m !== 'check') throw new RangeError(`style ${name} can only be 'check', not ${String(m)}`);
  };
  if (style.draws) {
    mode(style.draws.mode, 'draws');
    if (!Array.isArray(style.draws.allowed))
      throw new RangeError('style draws needs a list (it may be empty)');
    for (const d of style.draws.allowed)
      if (!STYLE_DRAWS.includes(d))
        throw new RangeError(`unknown style draw "${String(d)}" (${STYLE_DRAWS.join(', ')})`);
  }
  if (style.indexedArt) mode(style.indexedArt, 'indexedArt');
  if (style.tint) mode(style.tint, 'tint');
  if (style.spriteArea) {
    mode(style.spriteArea.mode, 'spriteArea');
    ints([style.spriteArea.left, style.spriteArea.top], 'spriteArea left and top', -4096, 4096);
  }
  if (style.onePalette) checkOnlyRule(style.onePalette, 'onePalette');
  if (style.paletteRanges) {
    const r = style.paletteRanges;
    checkOnlyRule(r.mode, 'paletteRanges');
    for (const k of ['tilemap', 'sprite'] as const) {
      const v = r[k];
      if (v === undefined) continue;
      if (!Array.isArray(v) || v.length !== 2)
        throw new RangeError(`style paletteRanges ${k} is [first, last]`);
      ints(v, `paletteRanges ${k}`, 0, 255);
      if (v[0] > v[1]) throw new RangeError(`style paletteRanges ${k}: first is past last`);
    }
  }
  if (style.scrollPlane) {
    const r = style.scrollPlane;
    checkOnlyRule(r.mode, 'scrollPlane');
    ints([r.width, r.height], 'scrollPlane size', 1, 65536);
    if (r.block !== undefined) ints([r.block], 'scrollPlane block', 1, 4096);
  }
  if (style.clip) {
    checkOnlyRule(style.clip.mode, 'clip');
    ints(style.clip.lefts, 'clip lefts', 0, 4096);
  }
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
  NES_COLORS,
  STYLE_FREE,
  STYLE_NES,
  STYLE_NES_LOOSE,
  STYLE_SNES,
  STYLE_NES_STRICT,
  STYLE_SNES_STRICT,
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
