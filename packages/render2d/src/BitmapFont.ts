// A fixed-width bitmap font: glyphs in a grid of cells of one image, in the order of
// `chars`. Stage.text draws each glyph as an image, so text takes the same options (tint,
// alpha, layer) as any image.
//
//   const font = new BitmapFont(fontImage, { width: 8, height: 8, chars: ' !"#$%&...' });
//   stage.text(font, 'SCORE 000100', 8, 8, { tint: rgba(255, 220, 120) });
//
// A character not in `chars` advances like a space; '\n' starts a new line.
import { Image2d, ImageFrame, checkInt } from './Image2d.js';

type BitmapFontOptions = {
  // Cell size in the image.
  width: number;
  height: number;
  // The characters of the cells, row by row.
  chars: string;
  // Horizontal step per character (default: width) and vertical step per line (default:
  // height).
  advance?: number;
  lineHeight?: number;
};

class BitmapFont {
  readonly width: number;
  readonly height: number;
  readonly advance: number;
  readonly lineHeight: number;
  private readonly glyphs = new Map<string, ImageFrame>();

  constructor(
    readonly image: Image2d,
    o: BitmapFontOptions,
  ) {
    this.width = checkInt(o.width, 'glyph width', 1, image.width);
    this.height = checkInt(o.height, 'glyph height', 1, image.height);
    this.advance = checkInt(o.advance ?? o.width, 'advance', 0, 1024);
    this.lineHeight = checkInt(o.lineHeight ?? o.height, 'line height', 0, 1024);
    const chars = Array.from(o.chars);
    const frames = image.frames(this.width, this.height);
    if (chars.length > frames.length)
      throw new RangeError(
        `font: ${chars.length} characters, but the image has ${frames.length} cells`,
      );
    chars.forEach((c, i) => {
      if (!this.glyphs.has(c)) this.glyphs.set(c, frames[i]!);
    });
  }

  // The glyph of one character, or undefined when the font does not have it.
  glyph(char: string): ImageFrame | undefined {
    return this.glyphs.get(char);
  }

  // Size of `text` in pixels: the widest line and the number of lines.
  measure(text: string): { width: number; height: number } {
    const lines = text.split('\n');
    let width = 0;
    for (const line of lines) width = Math.max(width, Array.from(line).length * this.advance);
    return { width, height: (lines.length - 1) * this.lineHeight + this.height };
  }
}

export { BitmapFont, BitmapFontOptions };
