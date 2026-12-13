// The limits of a 32-bit era console, as optional rules, and the meter that counts what a
// frame drew so a HardwareCheck can compare the two. Rules only report here ('check'):
// nothing changes how a frame is drawn. Every limit is optional; POLY_LIMITS_STRICT has all
// of them at the hardware's values, POLY_LIMITS_LOOSE only the budgets.
//
// The budgets (primitives and fill per frame) are magnitudes from the published figures of
// the era, not measurements: a game may set its own.
//
// A primitive is counted in triangle equivalents: a triangle 1 (a quad is two), a sprite, a
// rectangle, a line or a glyph 1, a turned sprite 2 (the consoles drew it as two
// triangles). Fill is pixels written, weighted: each pixel costs 1, plus `texture` when it
// is looked up in a texture and `semi` when it is mixed with the picture (read back first).

type CheckRule = { mode: 'check' };
type FillWeights = { texture: number; semi: number };

type PolyLimits = {
  // Picture sizes the console could show, as [width, height].
  resolution?: CheckRule & { sizes: readonly (readonly [number, number])[] };
  // Triangle equivalents per frame.
  primitives?: CheckRule & { limit: number };
  // Weighted pixels per frame.
  fill?: CheckRule & { limit: number; weights?: FillWeights };
  // The widest and tallest triangle on the picture (the consoles skipped larger ones).
  polygonSize?: CheckRule & { width: number; height: number };
  // The range of screen coordinates a corner may have.
  screenRange?: CheckRule & { min: number; max: number };
  // The largest texture side, and texture coordinates kept within 0 .. max - 1.
  textureSize?: CheckRule & { max: number };
  // Effects beyond the hardware: near-plane clipping, fog mixed into textures.
  extensions?: CheckRule;
  // A frame drawn over the last one instead of cleared: nothing stores that picture, so a
  // rewind or a restored snapshot cannot bring it back.
  keptPicture?: CheckRule;
};

type PolyRuleName = keyof PolyLimits;

// One broken rule in a frame: how often, the first occurrence's message and, when there is
// one, where on the picture. The same shape as render2d's StyleViolation.
type PolyViolation = {
  rule: PolyRuleName;
  count: number;
  message: string;
  x?: number;
  y?: number;
};

const DISPLAY_WIDTHS = [256, 320, 368, 512, 640];
const DISPLAY_HEIGHTS = [240, 256, 480, 512];
const DISPLAY_SIZES: readonly (readonly [number, number])[] = DISPLAY_WIDTHS.flatMap((w) =>
  DISPLAY_HEIGHTS.map((h) => [w, h] as const),
);

// About 180,000 textured, shaded triangles a second, at 60 frames a second.
const PRIMITIVES_PER_FRAME = 3000;
// About one plain pixel per GPU clock (some 33.9 MHz), at 60 frames a second.
const FILL_PER_FRAME = 560000;
const DEFAULT_WEIGHTS: FillWeights = { texture: 1, semi: 1 };

const POLY_LIMITS_STRICT: PolyLimits = {
  resolution: { mode: 'check', sizes: DISPLAY_SIZES },
  primitives: { mode: 'check', limit: PRIMITIVES_PER_FRAME },
  fill: { mode: 'check', limit: FILL_PER_FRAME },
  polygonSize: { mode: 'check', width: 1023, height: 511 },
  screenRange: { mode: 'check', min: -1024, max: 1023 },
  textureSize: { mode: 'check', max: 256 },
  extensions: { mode: 'check' },
  keptPicture: { mode: 'check' },
};

const POLY_LIMITS_LOOSE: PolyLimits = {
  primitives: { mode: 'check', limit: PRIMITIVES_PER_FRAME },
  fill: { mode: 'check', limit: FILL_PER_FRAME },
};

// Fill kinds: bit 0 textured, bit 1 semi-transparent.
const FILL_TEXTURE = 1,
  FILL_SEMI = 2;

export {
  PolyLimits,
  PolyRuleName,
  PolyViolation,
  FillWeights,
  DEFAULT_WEIGHTS,
  POLY_LIMITS_STRICT,
  POLY_LIMITS_LOOSE,
  DISPLAY_SIZES,
  FILL_TEXTURE,
  FILL_SEMI,
};
