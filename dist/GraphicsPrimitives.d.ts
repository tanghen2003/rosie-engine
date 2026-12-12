type GraphicPart = {
    tile: number;
    attr: number;
    dx: number;
    dy: number;
};
interface NesSpriteGraphics {
    readonly chr: Uint8Array;
    spriteRGB(attr: number, index: number): number[];
}
/** @deprecated Legacy, kept for existing games; use tilePixel with the flips from spriteOptions(attr). */
declare function spritePatternPixel(chr: ArrayLike<number>, tile: number, x: number, y: number, attr: number): number;
export { GraphicPart, NesSpriteGraphics, spritePatternPixel };
