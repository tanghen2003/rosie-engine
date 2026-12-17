import { PolyTexture } from '../PolyTypes.js';
declare const BLOCK = 64, BLOCKS_X: number, BLOCKS: number;
declare function blocksOf(x: number, y: number, w: number, h: number): number[];
declare function checkRect(what: string, x: number, y: number, w: number, h: number): void;
declare class GpuVram {
    private readonly mem;
    writes: number;
    readonly written: Uint32Array<ArrayBuffer>;
    readonly dirty: Uint8Array<ArrayBuffer>;
    get units(): ArrayLike<number>;
    touch(x: number, y: number, w: number, h: number): void;
    unchanged(x: number, y: number, w: number, h: number, since: number): boolean;
    write(x: number, y: number, w: number, h: number, data: ArrayLike<number>): void;
    read(x: number, y: number, w: number, h: number): Uint16Array;
    fill(x: number, y: number, w: number, h: number, value: number): void;
    copy(sx: number, sy: number, dx: number, dy: number, w: number, h: number): void;
    upload(tex: PolyTexture): void;
}
export { GpuVram, blocksOf, checkRect, BLOCK, BLOCKS, BLOCKS_X };
