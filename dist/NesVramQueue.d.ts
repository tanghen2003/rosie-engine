import { NTWrite, NesNametableMemory } from './NametableMemory.js';
/** @deprecated Legacy, kept for existing games; use TileLayer.setPalette (merges attribute quadrants for you). */
type MaskedWrite = {
    address: number;
    mask: number;
    value: number;
};
/** @deprecated Legacy, kept for existing games; use TileLayer, written in present(). */
declare class NesVramQueue {
    private readonly limit;
    private queued;
    revision: number;
    constructor(limit?: number);
    get size(): number;
    get pending(): boolean;
    private room;
    push(...writes: NTWrite[]): boolean;
    pushMasked(...writes: MaskedWrite[]): boolean;
    clear(): void;
    publish(memory: NesNametableMemory, lag?: boolean): NTWrite[];
}
export { MaskedWrite, NesVramQueue };
