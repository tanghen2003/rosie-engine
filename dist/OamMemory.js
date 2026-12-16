// Separate CPU-side build buffer and video-side DMA snapshot (64 entries, 256 bytes).
// The renderer consumes only the committed entries during normal gameplay.
class NesOamBuffer {
    constructor() {
        this.pending = [];
        this.visible = [];
        this.dirty = false;
        this.commits = 0;
    }
    get entries() {
        return this.visible;
    }
    reset() {
        this.pending = [];
        this.visible = [];
        this.dirty = false;
        this.commits = 0;
    }
    queue(entries) {
        this.pending = entries.slice(0, 64).map((e) => ({ ...e }));
        this.dirty = true;
    }
    publish(busy) {
        if (busy || !this.dirty)
            return false;
        this.visible = this.pending;
        this.pending = [];
        this.dirty = false;
        this.commits++;
        return true;
    }
    bytes() {
        const bytes = new Uint8Array(256).fill(0xf8);
        this.visible.forEach((e, i) => bytes.set([e.y, e.tile, e.attr, e.x], i * 4));
        return bytes;
    }
}
export { NesOamBuffer };
