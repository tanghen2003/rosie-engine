// @ts-check
// Ordering table: primitives in buckets by Z, drawn from the far bucket to the near one,
// and within a bucket in the order they were added (deterministic). There is no Z-buffer,
// so two faces in the wrong buckets cut through each other: the 32-bit era's sorting look.

/** @template P */
class OrderingTable {
  /** @param {number} buckets @param {number} zShift Z units per bucket, as a shift */
  constructor(buckets, zShift) {
    /** @type {P[][]} */
    this.buckets = Array.from({ length: buckets }, () => []);
    this.zShift = zShift;
  }
  clear() {
    for (const b of this.buckets) b.length = 0;
  }
  /** @param {number} z @param {P} prim */
  add(z, prim) {
    const i = Math.min(this.buckets.length - 1, Math.max(0, z >> this.zShift));
    this.buckets[i].push(prim);
  }
  /** @param {(prim: P) => void} fn */
  draw(fn) {
    for (let i = this.buckets.length - 1; i >= 0; i--) for (const p of this.buckets[i]) fn(p);
  }
}

export { OrderingTable };
