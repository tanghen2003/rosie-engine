// Ordering table: primitives in buckets by depth, drawn from the far bucket to the near
// one, and within a bucket in the order they were added, so the order is deterministic.
// There is no depth buffer: two faces in the wrong buckets cut through each other, the
// sorting look of the 32-bit consoles.
class OrderingTable {
    // `buckets` buckets of 1 << zShift depth units each; deeper primitives go in the last.
    constructor(buckets, zShift) {
        this.zShift = zShift;
        if (!Number.isInteger(buckets) || buckets < 1)
            throw new RangeError(`buckets ${buckets}`);
        if (!Number.isInteger(zShift) || zShift < 0 || zShift > 30)
            throw new RangeError(`zShift ${zShift}`);
        this.buckets = Array.from({ length: buckets }, () => []);
    }
    get size() {
        return this.buckets.length;
    }
    // Number of primitives waiting to be drawn.
    get count() {
        return this.buckets.reduce((n, b) => n + b.length, 0);
    }
    clear() {
        for (const b of this.buckets)
            b.length = 0;
    }
    add(z, prim) {
        const i = Math.min(this.buckets.length - 1, Math.max(0, z >> this.zShift));
        this.buckets[i].push(prim);
    }
    // Calls fn for every primitive, far to near.
    draw(fn) {
        for (let i = this.buckets.length - 1; i >= 0; i--)
            for (const p of this.buckets[i])
                fn(p);
    }
}
export { OrderingTable };
