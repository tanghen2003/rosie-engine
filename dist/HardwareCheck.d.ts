import type { Framebuffer15 } from './Framebuffer15.js';
import type { PolyTexture, PolyVertex } from './PolyTypes.js';
import { FillWeights, PolyLimits, PolyRuleName, PolyViolation } from './PolyLimits.js';
type Found = {
    count: number;
    message: string;
    x: number;
    y: number;
};
declare class PolyMeter {
    readonly limits: PolyLimits;
    primitives: number;
    dropped: number;
    readonly pixels: number[];
    covered: Uint8Array<ArrayBuffer>;
    readonly found: Map<keyof PolyLimits, Found>;
    readonly extensions: Map<string, number>;
    readonly textures: Map<Uint8Array<ArrayBufferLike> | Uint16Array<ArrayBufferLike>, Map<Uint16Array<ArrayBufferLike>, PolyTexture>>;
    constructor(limits: PolyLimits);
    reset(): void;
    cover(start: number, end: number): void;
    fill(kind: number, n: number): void;
    note(rule: PolyRuleName, message: string, x: number, y: number): void;
    extension(name: string): void;
    weightedFill(w?: FillWeights): number;
    allow(): boolean;
    corners(a: PolyVertex, b: PolyVertex, c: PolyVertex): PolyVertex[] | null;
    sprite(x: number, y: number, w: number, h: number, kind: number, area: number): boolean;
    texture(t: PolyTexture, u0: number, v0: number, u1: number, v1: number, x: number, y: number): void;
}
declare class HardwareCheck {
    readonly limits: PolyLimits;
    readonly meter: PolyMeter;
    private fb;
    private packed;
    constructor(limits: PolyLimits);
    begin(fb: Framebuffer15): void;
    private vramProblem;
    end(): PolyViolation[];
}
export { PolyMeter, HardwareCheck };
