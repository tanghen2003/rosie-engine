// Fixed-capacity per-frame event queue with deferred servicing.
//
// - When full, new events are rejected; older events are never evicted.
// - flush() delivers events in the configured order and empties the queue.
// - A frame boundary can be marked "busy": servicing is deferred and a wrapping
//   counter is advanced. When the counter wraps to zero the boundary is serviced
//   anyway, matching a byte-sized counter overflow.
type EventFlushOrder = 'oldest-first' | 'newest-first';

type BoundedEventQueueOptions = {
  capacity: number;
  order?: EventFlushOrder;
  // Modulus of the deferral counter. 0 means the counter never wraps.
  deferralWrap?: number;
};

class BoundedEventQueue<T> {
  private readonly pending: T[] = [];
  private deferred = 0;
  readonly capacity: number;
  readonly order: EventFlushOrder;
  readonly deferralWrap: number;

  constructor(options: BoundedEventQueueOptions) {
    const { capacity, order = 'oldest-first', deferralWrap = 0 } = options;
    if (!Number.isInteger(capacity) || capacity <= 0) throw new RangeError('capacity');
    if (!Number.isInteger(deferralWrap) || deferralWrap < 0) throw new RangeError('deferralWrap');
    this.capacity = capacity;
    this.order = order;
    this.deferralWrap = deferralWrap;
  }

  get size(): number {
    return this.pending.length;
  }

  get deferredBoundaries(): number {
    return this.deferred;
  }

  push(event: T): boolean {
    if (this.pending.length >= this.capacity) return false;
    this.pending.push(event);
    return true;
  }

  clear(): void {
    this.pending.length = 0;
    this.deferred = 0;
  }

  flush(deliver: (event: T) => void): void {
    if (this.order === 'newest-first') {
      while (this.pending.length) deliver(this.pending.pop()!);
    } else {
      const events = this.pending.splice(0);
      for (const event of events) deliver(event);
    }
  }

  // Returns whether this boundary was serviced.
  onBoundary(busy: boolean, deliver: (event: T) => void): boolean {
    if (busy) {
      this.deferred = this.deferralWrap
        ? (this.deferred + 1) % this.deferralWrap
        : this.deferred + 1;
      if (this.deferred !== 0) return false;
    }
    this.flush(deliver);
    return true;
  }

  // Services once after a deferred period ends. Returns false if nothing was deferred.
  resumeDeferred(deliver: (event: T) => void): boolean {
    if (!this.deferred) return false;
    this.flush(deliver);
    this.deferred = 0;
    return true;
  }
}

export { BoundedEventQueue, BoundedEventQueueOptions, EventFlushOrder };
