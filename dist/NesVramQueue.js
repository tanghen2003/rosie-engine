/** @deprecated Legacy, kept for existing games; use TileLayer, written in present(). */
class NesVramQueue {
    // limit: maximum queued operations per frame; 0 means unlimited.
    constructor(limit = 0) {
        this.limit = limit;
        this.queued = [];
        // Number of non-empty publishes.
        this.revision = 0;
        if (!Number.isInteger(limit) || limit < 0)
            throw new RangeError('limit');
    }
    get size() {
        return this.queued.length;
    }
    get pending() {
        return this.queued.length > 0;
    }
    room(count) {
        return !this.limit || this.queued.length + count <= this.limit;
    }
    // Queues writes as one unit: either all fit or none are queued.
    push(...writes) {
        if (!this.room(writes.length))
            return false;
        for (const write of writes)
            this.queued.push({ kind: 'write', write });
        return true;
    }
    pushMasked(...writes) {
        if (!this.room(writes.length))
            return false;
        for (const write of writes)
            this.queued.push({ kind: 'masked', write });
        return true;
    }
    clear() {
        this.queued = [];
    }
    // Returns the writes as applied; masked operations are resolved to plain writes.
    publish(memory, lag = false) {
        if (lag || !this.queued.length)
            return [];
        const applied = [];
        for (const op of this.queued) {
            let write;
            if (op.kind === 'write')
                write = op.write;
            else {
                const { address, mask, value } = op.write;
                const old = memory.pages[(address - 0x2000) >> 10][address & 1023];
                write = { address, bytes: Uint8Array.of((old & ~mask & 0xff) | (value & mask)) };
            }
            memory.write(write);
            applied.push(write);
        }
        this.queued = [];
        this.revision++;
        return applied;
    }
}
export { NesVramQueue };
