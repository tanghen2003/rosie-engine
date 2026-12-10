// Per-frame VRAM write queue for nametable memory.
//
// Plain writes and masked read-modify-write operations are applied in the order
// they were queued, at publish time, against the memory's current contents.
// A lag frame applies nothing and keeps the queue intact.
import { NTWrite, NesNametableMemory } from './NametableMemory.js';

/** @deprecated Legacy, kept for existing games; use TileLayer.setPalette (merges attribute quadrants for you). */
type MaskedWrite = { address: number; mask: number; value: number };
type QueuedVram = { kind: 'write'; write: NTWrite } | { kind: 'masked'; write: MaskedWrite };

/** @deprecated Legacy, kept for existing games; use TileLayer, written in present(). */
class NesVramQueue {
  private queued: QueuedVram[] = [];
  // Number of non-empty publishes.
  revision = 0;

  // limit: maximum queued operations per frame; 0 means unlimited.
  constructor(private readonly limit = 0) {
    if (!Number.isInteger(limit) || limit < 0) throw new RangeError('limit');
  }

  get size(): number {
    return this.queued.length;
  }

  get pending(): boolean {
    return this.queued.length > 0;
  }

  private room(count: number): boolean {
    return !this.limit || this.queued.length + count <= this.limit;
  }

  // Queues writes as one unit: either all fit or none are queued.
  push(...writes: NTWrite[]): boolean {
    if (!this.room(writes.length)) return false;
    for (const write of writes) this.queued.push({ kind: 'write', write });
    return true;
  }

  pushMasked(...writes: MaskedWrite[]): boolean {
    if (!this.room(writes.length)) return false;
    for (const write of writes) this.queued.push({ kind: 'masked', write });
    return true;
  }

  clear(): void {
    this.queued = [];
  }

  // Returns the writes as applied; masked operations are resolved to plain writes.
  publish(memory: NesNametableMemory, lag = false): NTWrite[] {
    if (lag || !this.queued.length) return [];
    const applied: NTWrite[] = [];
    for (const op of this.queued) {
      let write: NTWrite;
      if (op.kind === 'write') write = op.write;
      else {
        const { address, mask, value } = op.write;
        const old = memory.pages[(address - 0x2000) >> 10]![address & 1023]!;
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

export { MaskedWrite, NesVramQueue };
