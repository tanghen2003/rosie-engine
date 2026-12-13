// Text in small pixel fonts, drawn straight into a Framebuffer15 at whole-pixel scales,
// with an optional drop shadow. FONT_3X5 is a built-in 3x5 font: upper case, digits and the
// common punctuation (. , : ! ? ' " - + = / ( ) < > % _ * #). A font is glyphs of rows of
// '#' (lit) and '.', rows separated by spaces, every glyph the same size; characters it
// lacks draw as spaces.
import { Framebuffer15, rgb15 } from './Framebuffer15.js';
import { FILL_TEXTURE } from './PolyLimits.js';
import { polyTexture } from './PolyRaster.js';
import type { PolyTexture } from './PolyTypes.js';

const FONT_3X5: Readonly<Record<string, string>> = {
  A: '.#. #.# ### #.# #.#',
  B: '##. #.# ##. #.# ##.',
  C: '.## #.. #.. #.. .##',
  D: '##. #.# #.# #.# ##.',
  E: '### #.. ##. #.. ###',
  F: '### #.. ##. #.. #..',
  G: '.## #.. #.# #.# .##',
  H: '#.# #.# ### #.# #.#',
  I: '### .#. .#. .#. ###',
  J: '..# ..# ..# #.# .#.',
  K: '#.# #.# ##. #.# #.#',
  L: '#.. #.. #.. #.. ###',
  M: '#.# ### ### #.# #.#',
  N: '##. #.# #.# #.# #.#',
  O: '.#. #.# #.# #.# .#.',
  P: '##. #.# ##. #.. #..',
  Q: '.#. #.# #.# ##. .##',
  R: '##. #.# ##. #.# #.#',
  S: '.## #.. .#. ..# ##.',
  T: '### .#. .#. .#. .#.',
  U: '#.# #.# #.# #.# ###',
  V: '#.# #.# #.# #.# .#.',
  W: '#.# #.# ### ### #.#',
  X: '#.# #.# .#. #.# #.#',
  Y: '#.# #.# .#. .#. .#.',
  Z: '### ..# .#. #.. ###',
  0: '### #.# #.# #.# ###',
  1: '.#. ##. .#. .#. ###',
  2: '##. ..# .#. #.. ###',
  3: '##. ..# .#. ..# ##.',
  4: '#.# #.# ### ..# ..#',
  5: '### #.. ##. ..# ##.',
  6: '.## #.. ### #.# ###',
  7: '### ..# .#. .#. .#.',
  8: '### #.# ### #.# ###',
  9: '### #.# ### ..# ##.',
  ':': '... .#. ... .#. ...',
  '.': '... ... ... ... .#.',
  '-': '... ... ### ... ...',
  '!': '.#. .#. .#. ... .#.',
  '?': '##. ..# .#. ... .#.',
  ',': '... ... ... .#. #..',
  "'": '.#. .#. ... ... ...',
  '"': '#.# #.# ... ... ...',
  '/': '..# ..# .#. #.. #..',
  '+': '... .#. ### .#. ...',
  '=': '... ### ... ### ...',
  '(': '..# .#. .#. .#. ..#',
  ')': '#.. .#. .#. .#. #..',
  '<': '..# .#. #.. .#. ..#',
  '>': '#.. .#. ..# .#. #..',
  '%': '#.# ..# .#. #.. #.#',
  _: '... ... ... ... ###',
  '*': '... #.# .#. #.# ...',
  '#': '#.# ### #.# ### #.#',
  ' ': '... ... ... ... ...',
};

type TextOptions = { scale?: number; color?: number; shadow?: number | null };

class PixelFont {
  readonly width: number;
  readonly height: number;
  // Each glyph's rows as bit masks, the left column highest.
  private readonly masks = new Map<string, number[]>();
  private readonly blank: number[];
  // The glyphs as the hardware would hold them: a 16-color texture, 16 glyphs a row. Made
  // on first use; only the hardware check uses it (it counts towards video memory).
  private sheetTexture: PolyTexture | null = null;

  constructor(glyphs: Readonly<Record<string, string>> = FONT_3X5) {
    let size: number[] | null = null;
    for (const [ch, text] of Object.entries(glyphs)) {
      const rows = text.split(' ');
      if (rows.some((r) => !/^[.#]+$/.test(r) || r.length !== rows[0]!.length))
        throw new RangeError(`glyph '${ch}': rows of '#' and '.', all as wide`);
      if (size && (size[0] !== rows[0]!.length || size[1] !== rows.length))
        throw new RangeError(`glyph '${ch}' is not ${size[0]}x${size[1]}`);
      size = [rows[0]!.length, rows.length];
      this.masks.set(
        ch,
        rows.map((r) => [...r].reduce((m, c) => (m << 1) | (c === '#' ? 1 : 0), 0)),
      );
    }
    if (!size) throw new RangeError('font with no glyphs');
    [this.width, this.height] = size as [number, number];
    this.blank = new Array<number>(this.height).fill(0);
  }

  // The glyph sheet and the texel at the top left of each glyph.
  get sheet(): PolyTexture {
    if (this.sheetTexture) return this.sheetTexture;
    const up = (n: number) => {
      let p = 1;
      while (p < n) p <<= 1;
      return p;
    };
    const w = up(16 * this.width),
      h = up(Math.ceil(this.masks.size / 16) * this.height),
      texels = new Uint8Array(w * h),
      top = 1 << (this.width - 1);
    [...this.masks.values()].forEach((rows, i) =>
      rows.forEach((bits, ry) => {
        for (let rx = 0; rx < this.width; rx++)
          if (bits & (top >> rx))
            texels[((i >> 4) * this.height + ry) * w + (i & 15) * this.width + rx] = 1;
      }),
    );
    return (this.sheetTexture = polyTexture(w, h, texels, [[255, 255, 255]]));
  }

  // Width in pixels of a text at a scale: glyphs and one-column gaps, no trailing gap.
  textWidth(text: string, scale = 1): number {
    return text.length ? text.length * (this.width + 1) * scale - scale : 0;
  }

  // Draws text with its top-left corner at (x, y); x 'center' centers it on the picture.
  // Default: scale 2, white, a near-black shadow one scaled pixel down and right.
  draw(
    fb: Framebuffer15,
    text: string,
    x: number | 'center',
    y: number,
    o: TextOptions = {},
  ): void {
    const s = o.scale ?? 2,
      color = o.color ?? rgb15(232, 236, 244),
      shadow = o.shadow === undefined ? rgb15(4, 6, 12) : o.shadow;
    if (!Number.isInteger(s) || s < 1) throw new RangeError(`text scale ${s}`);
    const left = x === 'center' ? (fb.width - this.textWidth(text, s)) >> 1 : x;
    const step = this.width + 1,
      top = 1 << (this.width - 1);
    for (const [ink, off] of shadow === null
      ? [[color, 0]]
      : [
          [shadow, s],
          [color, 0],
        ])
      [...text].forEach((ch, k) => {
        // For the hardware check, a glyph is one textured sprite.
        const gx = left + k * step * s + off!,
          gy = y + off!,
          gw = this.width * s,
          gh = this.height * s;
        if (fb.meter) {
          if (!fb.meter.sprite(gx, gy, gw, gh, FILL_TEXTURE, fb.clippedArea(gx, gy, gw, gh)))
            return;
          const t = this.sheet;
          fb.meter.texture(t, 0, 0, this.width - 1, this.height - 1, gx, gy);
        }
        fb.gpu?.area(gx, gy, gx + gw, gy + gh);
        (this.masks.get(ch) ?? this.masks.get(' ') ?? this.blank).forEach((bits, ry) => {
          for (let rx = 0; rx < this.width; rx++)
            if (bits & (top >> rx))
              block(fb, left + (k * step + rx) * s + off!, y + ry * s + off!, s, ink!);
        });
      });
  }
}

// An s x s block of one color, clipped to the framebuffer's clip rectangle.
function block(fb: Framebuffer15, x: number, y: number, s: number, color: number): void {
  for (let j = 0; j < s; j++) {
    const yy = y + j;
    if (yy < fb.cy0 || yy >= fb.cy1) continue;
    const row = yy * fb.width;
    for (let i = 0; i < s; i++)
      if (x + i >= fb.cx0 && x + i < fb.cx1) fb.pixels[row + x + i] = color;
  }
}

export { PixelFont, FONT_3X5, TextOptions };
