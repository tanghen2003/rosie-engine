import { SpriteBuffer } from './SpriteBuffer.js';
type QuadColors = {
    w: number;
    h: number;
    texels: Uint16Array;
};
type QuadTable = {
    w: number;
    h: number;
    texels: Uint8Array;
    table: Uint16Array;
};
type QuadBank = {
    w: number;
    h: number;
    texels: Uint8Array;
    colors: 16 | 64 | 128 | 256;
};
type QuadTexture = QuadColors | QuadTable | QuadBank;
type QuadPoint = {
    x: number;
    y: number;
};
type QuadCorners = readonly [a: QuadPoint, b: QuadPoint, c: QuadPoint, d: QuadPoint];
type QuadShade = readonly [r: number, g: number, b: number];
type QuadCalc = 'replace' | 'half' | 'blend' | 'shadow';
type QuadDraw = {
    calc?: QuadCalc;
    mesh?: boolean;
    bank?: number;
};
type QuadOptions = QuadDraw & {
    gouraud?: readonly [QuadShade, QuadShade, QuadShade, QuadShade];
};
type LineOptions = QuadDraw & {
    gouraud?: readonly [QuadShade, QuadShade];
};
declare function paletteCode(first: number, o?: {
    priority?: number;
    mix?: number;
}): number;
declare function checkTexture(tex: QuadTexture, o: QuadDraw): void;
declare function checkPoints(points: readonly QuadPoint[], count: number): void;
declare function checkDraw(o: QuadOptions | LineOptions): void;
declare function inView(fb: SpriteBuffer, x0: number, y0: number, x1: number, y1: number): boolean;
export { QuadColors, QuadTable, QuadBank, QuadTexture, QuadPoint, QuadCorners, QuadShade, QuadCalc, QuadDraw, QuadOptions, LineOptions, paletteCode, checkTexture, checkPoints, checkDraw, inView, };
