declare class LruCache<K, V> {
    private limit;
    private readonly onEvict?;
    private readonly map;
    constructor(limit: number, onEvict?: ((key: K, value: V) => void) | undefined);
    get size(): number;
    get capacity(): number;
    has(key: K): boolean;
    get(key: K): V | undefined;
    set(key: K, value: V): void;
    delete(key: K): boolean;
    clear(): void;
    resize(limit: number): void;
    keys(): K[];
    private trim;
}
export { LruCache };
