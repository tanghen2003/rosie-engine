// render2d style presets for the NES look and limits (see Style.ts in @rosie-engine/render2d
// for the rules), and the NES colours they use. In @rosie-engine/nes/render2d.
import type { Style } from '@rosie-engine/render2d';
import { PPU_WIDTH, PPU_HEIGHT, SCROLL_PLANE_WIDTH, SCROLL_PLANE_HEIGHT } from './VirtualPpu.js';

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

const STYLE_NES: Style = {
  resolution: { mode: 'enforce', width: PPU_WIDTH, height: PPU_HEIGHT },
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
  resolution: { mode: 'enforce', height: PPU_HEIGHT },
  palette: STYLE_NES.palette,
  tileSize: STYLE_NES.tileSize,
};
// STYLE_NES with the hardware limits past the look: only tiles and sprites, indexed art,
// 64 sprites all 8x8 or all 8x16 (draw bigger characters from several images) from row 1
// and X 0..255, 256 background tiles (an empty one included), 16x16 attribute areas on a
// 512x480 plane, one background without flips or priority, one 32-colour palette
// (tiles 0..15, sprites 16..31), only scroll splits, and only the left-8 mask as a clip.
// A frame with no violations converts to the NES's picture unit (stageToNes) and draws
// the same there.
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
  scrollPlane: {
    mode: 'check',
    width: SCROLL_PLANE_WIDTH,
    height: SCROLL_PLANE_HEIGHT,
    block: 16,
  },
  clip: { mode: 'check', lefts: [0, 8] },
};

export { NES_COLORS, STYLE_NES, STYLE_NES_LOOSE, STYLE_NES_STRICT };
