import { VirtualPpu } from './VirtualPpu.js';
type Rgb = readonly number[];
type SpriteLimit = boolean | number;
declare function spritesPerLineLimit(limit: SpriteLimit): number;
type ScanlineScroll = (line: number) => {
    x: number;
    y: number;
} | undefined;
type PpuRenderOptions = {
    scanlineScroll?: ScanlineScroll;
    spriteLimit?: SpriteLimit;
    indices?: Uint8Array;
};
declare const LINE_INDEX = 31, LINE_BEHIND = 32, LINE_ZERO = 64;
type SpriteLine = {
    pixels: Uint8Array;
    selected: Int16Array;
    from: number;
    to: number;
};
declare const newSpriteLine: () => SpriteLine;
declare function nesSpriteLine(ppu: VirtualPpu, y: number, perLine: number, width: number, out: SpriteLine): number;
declare class PpuRenderer {
    private readonly bgColor;
    private readonly line;
    private readonly sprites;
    private readonly lut;
    droppedSprites: number;
    sprite0Hit: {
        x: number;
        y: number;
    } | null;
    render(ppu: VirtualPpu, system: readonly Rgb[], out: Uint8ClampedArray, options?: PpuRenderOptions): void;
    private drawBackground;
}
export { PpuRenderer, PpuRenderOptions, ScanlineScroll, SpriteLimit, spritesPerLineLimit, SpriteLine, LINE_INDEX, LINE_BEHIND, LINE_ZERO, newSpriteLine, nesSpriteLine, };
