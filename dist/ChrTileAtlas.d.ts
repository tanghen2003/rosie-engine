declare class NesChrTileAtlas {
    readonly width = 128;
    readonly height = 128;
    private readonly indices;
    private readonly bytes;
    private readonly valid;
    private updates;
    private readonly generations;
    generation(tile: number): number;
    get decodedTiles(): number;
    prepare(chr: ArrayLike<number>, tile: number): void;
    sync(chr: ArrayLike<number>): number[];
    pixel(tile: number, x: number, y: number, attr: number): number;
}
declare class TileDependentCache<V> {
    private readonly atlas;
    private readonly limit;
    private readonly entries;
    hits: number;
    misses: number;
    constructor(atlas: NesChrTileAtlas, limit?: number);
    get size(): number;
    get(key: string): V | undefined;
    set(key: string, tiles: readonly number[], value: V): void;
    clear(): void;
}
export { NesChrTileAtlas, TileDependentCache };
