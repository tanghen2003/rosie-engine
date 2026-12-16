import { GraphicPart } from './GraphicsPrimitives.js';
import { NesPaletteRam, Rgb } from './NesPaletteRam.js';
type SpriteRasterTarget = {
    ox: number;
    oy: number;
    width: number;
    height: number;
};
declare function rasterSpriteParts(parts: readonly GraphicPart[], chr: ArrayLike<number>, palette: NesPaletteRam, system: readonly Rgb[], target: SpriteRasterTarget, out: Uint8ClampedArray): void;
export { SpriteRasterTarget, rasterSpriteParts };
