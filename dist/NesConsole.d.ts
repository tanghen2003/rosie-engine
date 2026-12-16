import { RasterOutput, SnapshottableOutput } from '@rosie-engine/core';
import { VirtualPpu, NesMirroring, VirtualPpuOptions } from './VirtualPpu.js';
import { VirtualApu } from './VirtualApu.js';
import { PpuRenderer, PpuRenderOptions, SpriteLimit } from './PpuRenderer.js';
type Rgb = readonly number[];
declare const CONSOLE_SNAPSHOT_VERSION = 1;
declare class NesConsole implements RasterOutput, SnapshottableOutput {
    readonly systemPalette: readonly Rgb[];
    readonly ppu: VirtualPpu;
    readonly apu: VirtualApu;
    readonly renderer: PpuRenderer;
    readonly frame: Uint8ClampedArray;
    renderOptions: Omit<PpuRenderOptions, 'spriteLimit'>;
    spriteLimit: SpriteLimit;
    readonly width: number;
    readonly height: number;
    constructor(systemPalette: readonly Rgb[], mirroring?: NesMirroring, options?: VirtualPpuOptions);
    sprite0Hit: {
        x: number;
        y: number;
    } | null;
    renderHook: ((frame: Uint8ClampedArray) => void) | null;
    render(): Uint8ClampedArray;
    snapshot(): {
        version: number;
        ppu: import("./VirtualPpu.js").PpuSnapshot;
        apu: import("./VirtualApu.js").ApuSnapshot;
        spriteLimit: SpriteLimit;
    };
    restore(data: unknown): void;
}
declare function blitFrame(ctx: {
    putImageData(image: ImageData, x: number, y: number): void;
}, frame: Uint8ClampedArray, makeImage?: (data: Uint8ClampedArray, w: number, h: number) => ImageData, height?: number): void;
export { CONSOLE_SNAPSHOT_VERSION, NesConsole, blitFrame };
