// render2d style presets for the SNES look and limits (see Style.ts in
// @rosie-engine/render2d for the rules). In @rosie-engine/snes/render2d.
import type { Style } from '@rosie-engine/render2d';
import { SNES_WIDTH, SNES_HEIGHT } from './VirtualSnesPpu.js';

const STYLE_SNES: Style = {
  // 224 rows, or 239 with the SNES's overscan setting.
  resolution: {
    mode: 'enforce',
    sizes: [
      [SNES_WIDTH, SNES_HEIGHT],
      [SNES_WIDTH, 239],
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

// STYLE_SNES for the wide and tall pictures: hi-res (SnesConsole `hires`, 512 half-pixels
// wide), interlace (`interlace`, 448 or 478 rows) or both. 16 colors per tile and two
// backgrounds, as modes 5 and 6 have. Note: SnesStage draws a hi-res or interlace frame
// (and any frame with a row in mode 5 / 6) as one true-color image, so on that path
// `colorsPerTile` and `backgroundLayers` have nothing to check; they apply to frames drawn
// by other code at these sizes.
const STYLE_SNES_HIRES: Style = {
  ...STYLE_SNES,
  resolution: {
    mode: 'enforce',
    sizes: [
      [SNES_WIDTH * 2, SNES_HEIGHT],
      [SNES_WIDTH * 2, 239],
      [SNES_WIDTH * 2, SNES_HEIGHT * 2],
      [SNES_WIDTH * 2, 478],
      [SNES_WIDTH, SNES_HEIGHT * 2],
      [SNES_WIDTH, 478],
    ],
  },
  colorsPerTile: { mode: 'enforce', limit: 16 },
  backgroundLayers: { mode: 'enforce', limit: 2 },
};

export { STYLE_SNES, STYLE_SNES_STRICT, STYLE_SNES_HIRES };
