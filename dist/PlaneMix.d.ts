import { PerRow } from './PlaneTypes.js';
type ColorOffset = readonly [r: number, g: number, b: number];
type Finish = {
    mix: number;
    lineColor: boolean;
    offset: ColorOffset | null;
};
declare function rgba15(c: number): number;
declare class PlaneRow {
    readonly top: Int32Array;
    readonly below: Int32Array;
    readonly who: Uint8Array;
    readonly keep: Uint8Array;
    constructor(width: number);
    clear(back: number, plain: boolean): void;
    stack(src: Int32Array, id: number, hide: Uint8Array | null, keep: Uint8Array | null): void;
    cover(src: Int32Array, hide: Uint8Array | null): void;
    finish(how: readonly Finish[], line: number, add: boolean): void;
}
declare const rgbaTable: () => Int32Array<ArrayBufferLike>;
declare function checkOffset(o: ColorOffset): void;
declare const colorAt: (c: number | PerRow, y: number) => number;
export { PlaneRow, Finish, ColorOffset, checkOffset, colorAt, rgba15, rgbaTable };
