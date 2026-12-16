type BookArray = Uint8Array | Uint16Array | Uint32Array;
type SavedArray = {
    name: string;
    bits: number;
    length: number;
    blocks: string[];
};
declare class ArrayBook {
    private readonly names;
    private readonly arrays;
    private readonly counts;
    private readonly saved;
    private readonly waiting;
    add(a: BookArray): string;
    nameOf(a: BookArray): string | undefined;
    get(name: string): BookArray;
    save(arrays: Iterable<BookArray>): SavedArray[];
    private blocksOf;
    load(list: readonly SavedArray[]): void;
}
declare function pack(a: BookArray, from?: number, to?: number): string;
declare function unpack(s: string, a: BookArray, from?: number, to?: number): void;
export { ArrayBook, BookArray, SavedArray, pack, unpack };
