import { Framebuffer15 } from '../Framebuffer15.js';
declare class GpuMask {
    private readonly fb;
    check: boolean;
    set: boolean;
    readonly bits: Uint8Array;
    count: number;
    private x0;
    private y0;
    private x1;
    private y1;
    private readonly kept;
    constructor(fb: Framebuffer15);
    area(x0: number, y0: number, x1: number, y1: number): void;
    flush(): void;
    fill(x0: number, y0: number, x1: number, y1: number): void;
    load(units: ArrayLike<number>, at: number, stride: number): void;
}
export { GpuMask };
