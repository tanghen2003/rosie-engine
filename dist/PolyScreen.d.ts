import type { RasterOutput } from '@rosie-engine/core';
import { Framebuffer15 } from './Framebuffer15.js';
declare class PolyScreen implements RasterOutput {
    readonly width: number;
    readonly height: number;
    readonly fb: Framebuffer15;
    private readonly rgba;
    constructor(width?: number, height?: number);
    render(): Uint8ClampedArray;
}
export { PolyScreen };
