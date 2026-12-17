declare const quadColor: (r: number, g: number, b: number) => number;
declare class SpriteBuffer {
    readonly width: number;
    readonly height: number;
    readonly pixels: Uint16Array;
    cx0: number;
    cy0: number;
    cx1: number;
    cy1: number;
    hole: {
        x0: number;
        y0: number;
        x1: number;
        y1: number;
    } | null;
    visited: number;
    constructor(width: number, height: number);
    setClip(x: number, y: number, w: number, h: number): void;
    resetClip(): void;
    clear(): void;
    setHole(x: number, y: number, w: number, h: number): void;
    resetHole(): void;
    toRgba(out?: Uint8ClampedArray<ArrayBuffer>): Uint8ClampedArray;
}
export { SpriteBuffer, quadColor };
