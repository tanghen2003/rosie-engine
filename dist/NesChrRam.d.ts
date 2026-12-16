type ChrUpload = {
    address: number;
    bytes: Uint8Array;
};
/** @deprecated Legacy, kept for existing games; use setTile / VirtualPpu.write. */
declare class NesChrRam {
    readonly bytes: Uint8Array;
    private pending;
    uploads: number;
    revision: number;
    constructor(size?: number);
    get busy(): boolean;
    load(address: number, bytes: ArrayLike<number>): void;
    queue(address: number, bytes: ArrayLike<number>): boolean;
    publish(lag?: boolean): boolean;
    private check;
}
declare class ChrStream {
    private readonly source;
    private readonly destination;
    private readonly chunk;
    private offset;
    constructor(source: ArrayLike<number>, destination: number, chunk?: number);
    get done(): boolean;
    get position(): number;
    step(chr: NesChrRam): ChrUpload | null;
}
/** @deprecated Legacy, kept for existing games; use tilePixel(bytes, tile * 16, x, y). */
declare function chrTilePixel(chr: ArrayLike<number>, tile: number, x: number, y: number): number;
export { ChrUpload, NesChrRam, ChrStream, chrTilePixel };
