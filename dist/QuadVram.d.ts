import { ArrayBook, SavedArray } from './ArrayBook.js';
import { QuadTexture } from './QuadTypes.js';
declare const QUAD_VRAM_BYTES: number;
type VramSnapshot = {
    used: number;
    places: [name: string, at: number][];
    arrays: SavedArray[];
};
declare class QuadVram {
    readonly reserved: number;
    private readonly book;
    private readonly places;
    private next;
    constructor(reserved?: number, book?: ArrayBook);
    get used(): number;
    get free(): number;
    load(tex: QuadTexture): number;
    has(tex: QuadTexture): boolean;
    clear(): void;
    snapshot(): VramSnapshot;
    restore(s: VramSnapshot): void;
    private holds;
    private find;
    private place;
}
declare function textureBytes(tex: QuadTexture): number;
export { QuadVram, VramSnapshot, QUAD_VRAM_BYTES, textureBytes };
