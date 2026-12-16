// Indexed 128x128 tile sheet; live CHR bytes remain authoritative.
class NesChrTileAtlas {
  readonly width = 128;
  readonly height = 128;
  private readonly indices = new Uint8Array(128 * 128);
  private readonly bytes = new Uint8Array(4096);
  private readonly valid = new Uint8Array(256);
  private updates = 0;
  private readonly generations = new Uint32Array(256);
  generation(tile: number) {
    return this.generations[tile] ?? 0;
  }
  get decodedTiles() {
    return this.updates;
  }
  prepare(chr: ArrayLike<number>, tile: number) {
    if (!Number.isInteger(tile) || tile < 0 || tile >= 256) return;
    const off = tile * 16;
    let changed = !this.valid[tile];
    for (let j = 0; j < 16 && !changed; j++) changed = this.bytes[off + j] !== (chr[off + j] ?? 0);
    if (!changed) return;
    for (let j = 0; j < 16; j++) this.bytes[off + j] = chr[off + j] ?? 0;
    this.valid[tile] = 1;
    this.updates++;
    this.generations[tile]!++;
    const x0 = (tile & 15) * 8,
      y0 = (tile >> 4) * 8;
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const bit = 7 - x;
        this.indices[(y0 + y) * 128 + x0 + x] =
          ((chr[off + y]! >> bit) & 1) | (((chr[off + y + 8]! >> bit) & 1) << 1);
      }
  }
  // Re-checks every tile against live CHR; returns the tiles that changed.
  sync(chr: ArrayLike<number>): number[] {
    const changed: number[] = [];
    for (let tile = 0; tile < 256; tile++) {
      const before = this.generations[tile];
      this.prepare(chr, tile);
      if (this.generations[tile] !== before) changed.push(tile);
    }
    return changed;
  }
  // Coordinates are expected in 0..7; values outside are not range-checked.
  pixel(tile: number, x: number, y: number, attr: number): number {
    if (!Number.isInteger(tile) || tile < 0 || tile >= 256) return 0;
    return this.indices[
      ((tile >> 4) * 8 + (attr & 128 ? 7 - y : y)) * 128 + (tile & 15) * 8 + (attr & 64 ? 7 - x : x)
    ]!;
  }
}
// Cache whose entries depend on CHR tiles. An entry stays valid while every tile
// it was built from keeps the generation it had then, so a CHR upload invalidates
// only the entries that use the changed tiles instead of the whole cache.
class TileDependentCache<V> {
  private readonly entries = new Map<string, { tiles: number[]; stamps: number[]; value: V }>();
  hits = 0;
  misses = 0;
  constructor(
    private readonly atlas: NesChrTileAtlas,
    private readonly limit = 256,
  ) {}
  get size() {
    return this.entries.size;
  }
  get(key: string): V | undefined {
    const e = this.entries.get(key);
    if (e && e.tiles.every((t, i) => this.atlas.generation(t) === e.stamps[i])) {
      this.hits++;
      this.entries.delete(key);
      this.entries.set(key, e);
      return e.value;
    }
    if (e) this.entries.delete(key);
    this.misses++;
    return undefined;
  }
  set(key: string, tiles: readonly number[], value: V) {
    const unique = [...new Set(tiles)];
    this.entries.delete(key);
    this.entries.set(key, {
      tiles: unique,
      stamps: unique.map((t) => this.atlas.generation(t)),
      value,
    });
    if (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value!);
  }
  clear() {
    this.entries.clear();
  }
}
export { NesChrTileAtlas, TileDependentCache };
