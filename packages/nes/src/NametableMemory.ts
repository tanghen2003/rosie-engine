/** @deprecated Legacy, kept for existing games; use VirtualPpu.write / TileLayer. */
type NTWrite = { address: number; bytes: Uint8Array };
// Two physical 1 KiB nametable pages. The game supplies the write order.
/** @deprecated Legacy, kept for existing games; use VirtualPpu (vram with every mirroring mode) and TileLayer. */
class NesNametableMemory {
  readonly pages = [new Uint8Array(1024), new Uint8Array(1024)];
  write(w: NTWrite) {
    this.pages[(w.address - 0x2000) >> 10]!.set(w.bytes, w.address & 1023);
  }
  // Decodes one page to palette indices (0 = transparent). Pass `out` to reuse a buffer.
  static visibleIndices(
    page: Uint8Array,
    chr: ArrayLike<number>,
    pixel?: (tile: number, x: number, y: number) => number,
    out: Uint8Array = new Uint8Array(256 * 240),
  ): Uint8Array {
    for (let ty = 0; ty < 30; ty++)
      for (let tx = 0; tx < 32; tx++) {
        const attr = page[960 + (ty >> 2) * 8 + (tx >> 2)]!,
          base = ((attr >> ((tx & 2 ? 2 : 0) + (ty & 2 ? 4 : 0))) & 3) * 4,
          tile = page[ty * 32 + tx]!,
          off = tile * 16;
        for (let y = 0; y < 8; y++) {
          const row = (ty * 8 + y) * 256 + tx * 8;
          if (pixel) {
            for (let x = 0; x < 8; x++) {
              const c = pixel(tile, x, y);
              out[row + x] = c ? base + c : 0;
            }
            continue;
          }
          const lo = chr[off + y]!,
            hi = chr[off + y + 8]!;
          for (let x = 0; x < 8; x++) {
            const bit = 7 - x,
              c = ((lo >> bit) & 1) | (((hi >> bit) & 1) << 1);
            out[row + x] = c ? base + c : 0;
          }
        }
      }
    return out;
  }
}
export { NTWrite, NesNametableMemory };
