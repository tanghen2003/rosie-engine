import { VirtualPpu } from './VirtualPpu.js';
type Rgb = readonly number[];
declare const PLANE_WIDTH = 512;
declare const PLANE_HEIGHT = 480;
declare const SPRITE_LINE_LIMIT = 8;
declare function paletteColors(ppu: VirtualPpu, system: readonly Rgb[]): Rgb[];
declare function drawNametables(ppu: VirtualPpu, system: readonly Rgb[], out?: Uint8ClampedArray<ArrayBuffer>): Uint8ClampedArray;
declare function drawPatternTable(ppu: VirtualPpu, table: 0 | 1, palette: number, system: readonly Rgb[], out?: Uint8ClampedArray<ArrayBuffer>): Uint8ClampedArray;
type ScrollSegment = {
    line: number;
    end: number;
    x: number;
    y: number;
};
declare function scrollSegments(ppu: VirtualPpu): ScrollSegment[];
type SpriteBox = {
    index: number;
    x: number;
    y: number;
    width: number;
    height: number;
    tile: number;
    attributes: number;
};
declare function spriteBoxes(ppu: VirtualPpu): SpriteBox[];
declare function spritesPerLine(ppu: VirtualPpu): Uint8Array;
export { PLANE_WIDTH, PLANE_HEIGHT, SPRITE_LINE_LIMIT, ScrollSegment, SpriteBox, paletteColors, drawNametables, drawPatternTable, scrollSegments, spriteBoxes, spritesPerLine, };
