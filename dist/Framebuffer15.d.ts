import { GpuHooks, SemiMode } from './PolyTypes.js';
import type { PolyMeter } from './HardwareCheck.js';
declare const rgb15: (r: number, g: number, b: number) => number;
declare class Framebuffer15 {
    readonly width: number;
    readonly height: number;
    readonly pixels: Uint16Array;
    triangles: number;
    filled: number;
    dither: boolean;
    meter: PolyMeter | null;
    gpu: GpuHooks | null;
    cx0: number;
    cy0: number;
    cx1: number;
    cy1: number;
    constructor(width: number, height: number);
    setClip(x: number, y: number, w: number, h: number): void;
    clippedArea(x: number, y: number, w: number, h: number): number;
    resetClip(): void;
    clear(color: number): void;
    resetCounts(): void;
    toRgba(out?: Uint8ClampedArray<ArrayBuffer>): Uint8ClampedArray;
    rect(x: number, y: number, w: number, h: number, color: number, semi?: SemiMode): void;
    fill(x: number, y: number, w: number, h: number, color: number): void;
    dim(x?: number, y?: number, w?: number, h?: number): void;
}
export { Framebuffer15, rgb15 };
