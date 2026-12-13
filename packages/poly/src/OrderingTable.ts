// Ordering table: primitives in buckets by depth, drawn from the far bucket to the near
// one, and within a bucket in the order they were added, so the order is deterministic.
// There is no depth buffer: two faces in the wrong buckets cut through each other, the
// sorting look of the 32-bit consoles.

class OrderingTable<P> {
  private readonly buckets: P[][];

  // `buckets` buckets of 1 << zShift depth units each; deeper primitives go in the last.
  constructor(
    buckets: number,
    readonly zShift: number,
  ) {
    if (!Number.isInteger(buckets) || buckets < 1) throw new RangeError(`buckets ${buckets}`);
    if (!Number.isInteger(zShift) || zShift < 0 || zShift > 30)
      throw new RangeError(`zShift ${zShift}`);
    this.buckets = Array.from({ length: buckets }, () => []);
  }

  get size(): number {
    return this.buckets.length;
  }

  // Number of primitives waiting to be drawn.
  get count(): number {
    return this.buckets.reduce((n, b) => n + b.length, 0);
  }

  clear(): void {
    for (const b of this.buckets) b.length = 0;
  }

  add(z: number, prim: P): void {
    const i = Math.min(this.buckets.length - 1, Math.max(0, z >> this.zShift));
    this.buckets[i]!.push(prim);
  }

  // Calls fn for every primitive, far to near.
  draw(fn: (prim: P) => void): void {
    for (let i = this.buckets.length - 1; i >= 0; i--) for (const p of this.buckets[i]!) fn(p);
  }
}

export { OrderingTable };
