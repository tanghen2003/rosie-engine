declare class OrderingTable<P> {
    readonly zShift: number;
    private readonly buckets;
    constructor(buckets: number, zShift: number);
    get size(): number;
    get count(): number;
    clear(): void;
    add(z: number, prim: P): void;
    draw(fn: (prim: P) => void): void;
}
export { OrderingTable };
