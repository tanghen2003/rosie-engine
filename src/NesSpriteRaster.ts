// Rasterizes a group of sprite parts (a metasprite) into an RGBA buffer.
// Parts are drawn last-to-first so earlier parts end up on top.
import { GraphicPart, spritePatternPixel } from './GraphicsPrimitives.js';
import { NesPaletteRam, Rgb } from './NesPaletteRam.js';

type SpriteRasterTarget = { ox: number; oy: number; width: number; height: number };

function rasterSpriteParts(
  parts: readonly GraphicPart[],
  chr: ArrayLike<number>,
  palette: NesPaletteRam,
  system: readonly Rgb[],
  target: SpriteRasterTarget,
  out: Uint8ClampedArray,
): void {
  out.fill(0);
  const { ox, oy, width, height } = target;
  for (let j = parts.length - 1; j >= 0; j--) {
    const part = parts[j]!;
    for (let yy = 0; yy < 8; yy++)
      for (let xx = 0; xx < 8; xx++) {
        const index = spritePatternPixel(chr, part.tile, xx, yy, part.attr);
        if (!index) continue;
        const x = part.dx - ox + xx,
          y = part.dy - oy + yy;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const p = (y * width + x) * 4,
          rgb = system[palette.spriteColor(part.attr, index)]!;
        out[p] = rgb[0];
        out[p + 1] = rgb[1];
        out[p + 2] = rgb[2];
        out[p + 3] = 255;
      }
  }
}

export { SpriteRasterTarget, rasterSpriteParts };
