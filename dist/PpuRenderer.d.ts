import { VirtualPpu, PpuControl, PpuMask } from './VirtualPpu.js';
type Rgb = readonly number[];
type LineRegs = {
    readonly mask: PpuMask;
    readonly control: PpuControl;
    readonly chr: Uint8Array;
    readonly palette: Uint8Array;
};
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
declare function nesSpriteLine(ppu: VirtualPpu, y: number, perLine: number, width: number, out: SpriteLine, regs?: LineRegs): number;
declare class PpuRenderer {
    private readonly bgColor;
    private readonly line;
    private readonly sprites;
    private readonly lut;
    private cursor;
    droppedSprites: number;
    sprite0Hit: {
        x: number;
        y: number;
    } | null;
    render(ppu: VirtualPpu, system: readonly Rgb[], out: Uint8ClampedArray, options?: PpuRenderOptions): void;
    private fillLut;
    private mergeSprites;
    private writeRow;
}
declare function nesBackgroundLine(ppu: VirtualPpu, y: number, sx: number, sy: number, width: number, bg: Uint8Array, regs?: LineRegs): void;
export { PpuRenderer, PpuRenderOptions, ScanlineScroll, SpriteLimit, spritesPerLineLimit, SpriteLine, LINE_INDEX, LINE_BEHIND, LINE_ZERO, newSpriteLine, nesSpriteLine, nesBackgroundLine, LineRegs, };
