import type { RasterOutput, SnapshottableOutput } from '@rosie-engine/core';
import { Framebuffer15 } from '../Framebuffer15.js';
import { VramLayout } from '../VramLayout.js';
import { GpuRect, VirtualGpu } from './VirtualGpu.js';
type PolyConsoleOptions = {
    width?: number;
    height?: number;
    double?: boolean;
    keepPictures?: boolean;
};
declare class PolyConsole implements RasterOutput, SnapshottableOutput {
    readonly gpu: VirtualGpu;
    readonly width: number;
    readonly height: number;
    readonly keepPictures: boolean;
    readonly pictures: readonly GpuRect[];
    private next;
    constructor(o?: PolyConsoleOptions);
    layout(): VramLayout;
    begin(): Framebuffer15;
    end(): void;
    render(): Uint8ClampedArray;
    snapshot(): {
        version: number;
        gpu: import("./VirtualGpu.js").GpuSnapshot;
        next: number;
    };
    restore(data: unknown): void;
}
export { PolyConsole, PolyConsoleOptions };
