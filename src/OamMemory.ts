type NesOamEntry = { x: number; y: number; tile: number; attr: number; slot: number };
// Separate CPU-side build buffer and video-side DMA snapshot (64 entries, 256 bytes).
// The renderer consumes only the committed entries during normal gameplay.
class NesOamBuffer {
  private pending: NesOamEntry[] = [];
  private visible: NesOamEntry[] = [];
  private dirty = false;
  commits = 0;
  get entries(): readonly NesOamEntry[] {
    return this.visible;
  }
  reset() {
    this.pending = [];
    this.visible = [];
    this.dirty = false;
    this.commits = 0;
  }
  queue(entries: readonly NesOamEntry[]) {
    this.pending = entries.slice(0, 64).map((e) => ({ ...e }));
    this.dirty = true;
  }
  publish(busy: boolean) {
    if (busy || !this.dirty) return false;
    this.visible = this.pending;
    this.pending = [];
    this.dirty = false;
    this.commits++;
    return true;
  }
  bytes(): Uint8Array {
    const bytes = new Uint8Array(256).fill(0xf8);
    this.visible.forEach((e, i) => bytes.set([e.y, e.tile, e.attr, e.x], i * 4));
    return bytes;
  }
}

export { NesOamEntry, NesOamBuffer };
