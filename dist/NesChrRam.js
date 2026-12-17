/** @deprecated Legacy, kept for existing games; use setTile / VirtualPpu.write. */
class NesChrRam {
    constructor(size = 4096) {
        this.pending = null;
        this.uploads = 0;
        // Increments whenever the pattern memory changes.
        this.revision = 0;
        if (!Number.isInteger(size) || size <= 0 || size % 16)
            throw new RangeError('size');
        this.bytes = new Uint8Array(size);
    }
    get busy() {
        return this.pending !== null;
    }
    // Immediate copy, for forced-blank loads outside the frame loop.
    load(address, bytes) {
        this.check(address, bytes.length);
        this.bytes.set(bytes, address);
        this.revision++;
    }
    queue(address, bytes) {
        if (this.pending)
            return false;
        this.check(address, bytes.length);
        this.pending = { address, bytes: Uint8Array.from(bytes) };
        return true;
    }
    // Returns true when an upload was committed.
    publish(lag = false) {
        if (lag || !this.pending)
            return false;
        this.bytes.set(this.pending.bytes, this.pending.address);
        this.pending = null;
        this.uploads++;
        this.revision++;
        return true;
    }
    check(address, length) {
        if (!Number.isInteger(address) || address < 0 || address + length > this.bytes.length)
            throw new RangeError('CHR address');
    }
}
// Streams a source block into CHR RAM in fixed-size chunks, one chunk per step.
class ChrStream {
    constructor(source, destination, chunk = 32) {
        this.source = source;
        this.destination = destination;
        this.chunk = chunk;
        this.offset = 0;
        if (!Number.isInteger(chunk) || chunk <= 0)
            throw new RangeError('chunk');
    }
    get done() {
        return this.offset >= this.source.length;
    }
    get position() {
        return this.offset;
    }
    // Queues the next chunk. Returns the queued upload, or null when finished or busy.
    step(chr) {
        if (this.done || chr.busy)
            return null;
        const bytes = Uint8Array.from(Array.prototype.slice.call(this.source, this.offset, this.offset + this.chunk));
        const address = this.destination + this.offset;
        chr.queue(address, bytes);
        this.offset += this.chunk;
        return { address, bytes };
    }
}
// 2-bit pixel of an 8x8 tile in planar NES format (no flipping).
/** @deprecated Legacy, kept for existing games; use tilePixel(bytes, tile * 16, x, y). */
function chrTilePixel(chr, tile, x, y) {
    const off = tile * 16, bit = 7 - x;
    return ((chr[off + y] >> bit) & 1) | (((chr[off + y + 8] >> bit) & 1) << 1);
}
export { NesChrRam, ChrStream, chrTilePixel };
