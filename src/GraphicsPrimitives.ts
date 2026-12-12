type GraphicPart = { tile: number; attr: number; dx: number; dy: number };
// NES pixel interface; neither stage rules nor game object types are needed by the compositor.
interface NesSpriteGraphics {
  readonly chr: Uint8Array;
  spriteRGB(attr: number, index: number): number[];
}
/** @deprecated Legacy, kept for existing games; use tilePixel with the flips from spriteOptions(attr). */
function spritePatternPixel(
  chr: ArrayLike<number>,
  tile: number,
  x: number,
  y: number,
  attr: number,
): number {
  const row = attr & 128 ? 7 - y : y,
    bit = attr & 64 ? x : 7 - x,
    off = tile * 16;
  return ((chr[off + row]! >> bit) & 1) | (((chr[off + row + 8]! >> bit) & 1) << 1);
}
export { GraphicPart, NesSpriteGraphics, spritePatternPixel };
