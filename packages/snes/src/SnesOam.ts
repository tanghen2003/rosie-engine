// The SNES OAM image (544 bytes: four bytes per sprite, then two high bits per sprite) and
// ROSIE's extra position bits for bigger pictures (oamXHigh, oamYHigh): packing sprites
// into it and reading positions back.
import { SnesSprite } from './SnesRegisters.js';

// Where the extra position bits apply: X has eleven bits on a wide picture, Y nine on a
// tall one.
type OamShape = { wide: boolean; tall: boolean; height: number };

// Unused sprites sit at x = -256, y = 224: outside the picture for every size and wrap.
// On a wide picture their extra X bits are set too, so they stay at -256 and not +1792; on
// a tall one Y is read as 480 (-32), still hidden by X.
function hideAll(oam: Uint8Array, xHigh: Uint8Array, yHigh: Uint8Array, shape: OamShape) {
  oam.fill(0);
  for (let i = 0; i < 128; i++) oam[i * 4 + 1] = 0xe0;
  oam.fill(0x55, 512);
  xHigh.fill(shape.wide ? 3 : 0);
  yHigh.fill(shape.tall ? 1 : 0);
}

// After a raw 544-byte image was copied in: every sprite keeps the place it would have at
// 256x224. X is sign-extended, and Y at the bottom of a 224-line picture (wrapping in
// above the top) becomes 480..511. `baseHeight` is the hardware's 224.
function highBitsFromImage(
  oam: Uint8Array,
  xHigh: Uint8Array,
  yHigh: Uint8Array,
  shape: OamShape,
  baseHeight: number,
) {
  for (let i = 0; i < 128; i++) {
    const bit8 = (oam[512 + (i >> 2)]! >> ((i & 3) * 2)) & 1;
    xHigh[i] = shape.wide && bit8 ? 3 : 0;
    yHigh[i] = shape.tall && oam[i * 4 + 1]! >= baseHeight ? 1 : 0;
  }
}

// OAM from sprites (first 128 used); the rest are hidden.
function packSprites(
  oam: Uint8Array,
  xHigh: Uint8Array,
  yHigh: Uint8Array,
  shape: OamShape,
  sprites: readonly SnesSprite[],
) {
  const { wide, tall } = shape;
  hideAll(oam, xHigh, yHigh, shape);
  const n = Math.min(128, sprites.length);
  for (let i = 0; i < n; i++) {
    const s = sprites[i]!;
    const tile = s.tile & 0x1ff,
      x = s.x & (wide ? 0x7ff : 0x1ff);
    const palette = (s.palette ?? 0) & 7,
      priority = (s.priority ?? 2) & 3;
    oam[i * 4] = x & 0xff;
    oam[i * 4 + 1] = s.y & 0xff;
    oam[i * 4 + 2] = tile & 0xff;
    oam[i * 4 + 3] =
      (tile >> 8) | (palette << 1) | (priority << 4) | (s.hflip ? 0x40 : 0) | (s.vflip ? 0x80 : 0);
    xHigh[i] = wide ? x >> 9 : 0;
    yHigh[i] = tall ? (s.y >> 8) & 1 : 0;
    const hi = ((x >> 8) & 1) | (s.large ? 2 : 0),
      shift = (i & 3) * 2;
    oam[512 + (i >> 2)] = (oam[512 + (i >> 2)]! & ~(3 << shift)) | (hi << shift);
  }
}

export { OamShape, hideAll, highBitsFromImage, packSprites };
