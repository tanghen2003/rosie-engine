class BoundedEventQueue {
    constructor(options) {
        this.pending = [];
        this.deferred = 0;
        const { capacity, order = 'oldest-first', deferralWrap = 0 } = options;
        if (!Number.isInteger(capacity) || capacity <= 0)
            throw new RangeError('capacity');
        if (!Number.isInteger(deferralWrap) || deferralWrap < 0)
            throw new RangeError('deferralWrap');
        this.capacity = capacity;
        this.order = order;
        this.deferralWrap = deferralWrap;
    }
    get size() {
        return this.pending.length;
    }
    get deferredBoundaries() {
        return this.deferred;
    }
    push(event) {
        if (this.pending.length >= this.capacity)
            return false;
        this.pending.push(event);
        return true;
    }
    clear() {
        this.pending.length = 0;
        this.deferred = 0;
    }
    flush(deliver) {
        if (this.order === 'newest-first') {
            while (this.pending.length)
                deliver(this.pending.pop());
        }
        else {
            const events = this.pending.splice(0);
            for (const event of events)
                deliver(event);
        }
    }
    // Returns whether this boundary was serviced.
    onBoundary(busy, deliver) {
        if (busy) {
            this.deferred = this.deferralWrap
                ? (this.deferred + 1) % this.deferralWrap
                : this.deferred + 1;
            if (this.deferred !== 0)
                return false;
        }
        this.flush(deliver);
        return true;
    }
    // Services once after a deferred period ends. Returns false if nothing was deferred.
    resumeDeferred(deliver) {
        if (!this.deferred)
            return false;
        this.flush(deliver);
        this.deferred = 0;
        return true;
    }
}
export { BoundedEventQueue };
