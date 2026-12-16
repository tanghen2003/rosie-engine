/** @deprecated Legacy, kept for existing games; use VirtualPpu.write / TileLayer. */
type NTWrite = {
    address: number;
    bytes: Uint8Array;
};
/** @deprecated Legacy, kept for existing games; use VirtualPpu (vram with every mirroring mode) and TileLayer. */
declare class NesNametableMemory {
    readonly pages: Uint8Array<ArrayBuffer>[];
    write(w: NTWrite): void;
    static visibleIndices(page: Uint8Array, chr: ArrayLike<number>, pixel?: (tile: number, x: number, y: number) => number, out?: Uint8Array): Uint8Array;
}
export { NTWrite, NesNametableMemory };
