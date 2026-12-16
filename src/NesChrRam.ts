// CHR RAM with a single pending upload, committed on a non-lag frame boundary.
//
// The game prepares at most one chunk at a time. publish() copies it into the
// pattern memory. A lag frame leaves the chunk pending.
type ChrUpload = { address: number; bytes: Uint8Array };

/** @deprecated Legacy, kept for existing games; use setTile / VirtualPpu.write. */
class NesChrRam {
  readonly bytes: Uint8Array;
  private pending: ChrUpload | null = null;
  uploads = 0;
  // Increments whenever the pattern memory changes.
  revision = 0;

  constructor(size = 4096) {
    if (!Number.isInteger(size) || size <= 0 || size % 16) throw new RangeError('size');
    this.bytes = new Uint8Array(size);
  }

  get busy(): boolean {
    return this.pending !== null;
  }

  // Immediate copy, for forced-blank loads outside the frame loop.
  load(address: number, bytes: ArrayLike<number>): void {
    this.check(address, bytes.length);
    this.bytes.set(bytes, address);
    this.revision++;
  }

  queue(address: number, bytes: ArrayLike<number>): boolean {
    if (this.pending) return false;
    this.check(address, bytes.length);
    this.pending = { address, bytes: Uint8Array.from(bytes) };
    return true;
  }

  // Returns true when an upload was committed.
  publish(lag = false): boolean {
    if (lag || !this.pending) return false;
    this.bytes.set(this.pending.bytes, this.pending.address);
    this.pending = null;
    this.uploads++;
    this.revision++;
    return true;
  }

  private check(address: number, length: number): void {
    if (!Number.isInteger(address) || address < 0 || address + length > this.bytes.length)
      throw new RangeError('CHR address');
  }
}

// Streams a source block into CHR RAM in fixed-size chunks, one chunk per step.
class ChrStream {
  private offset = 0;

  constructor(
    private readonly source: ArrayLike<number>,
    private readonly destination: number,
    private readonly chunk = 32,
  ) {
    if (!Number.isInteger(chunk) || chunk <= 0) throw new RangeError('chunk');
  }

  get done(): boolean {
    return this.offset >= this.source.length;
  }

  get position(): number {
    return this.offset;
  }

  // Queues the next chunk. Returns the queued upload, or null when finished or busy.
  step(chr: NesChrRam): ChrUpload | null {
    if (this.done || chr.busy) return null;
    const bytes = Uint8Array.from(
      Array.prototype.slice.call(this.source, this.offset, this.offset + this.chunk) as number[],
    );
    const address = this.destination + this.offset;
    chr.queue(address, bytes);
    this.offset += this.chunk;
    return { address, bytes };
  }
}

// 2-bit pixel of an 8x8 tile in planar NES format (no flipping).
/** @deprecated Legacy, kept for existing games; use tilePixel(bytes, tile * 16, x, y). */
function chrTilePixel(chr: ArrayLike<number>, tile: number, x: number, y: number): number {
  const off = tile * 16,
    bit = 7 - x;
  return ((chr[off + y]! >> bit) & 1) | (((chr[off + y + 8]! >> bit) & 1) << 1);
}

export { ChrUpload, NesChrRam, ChrStream, chrTilePixel };
