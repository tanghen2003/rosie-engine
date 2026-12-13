// The video memory of a 32-bit era GPU: 1024 x 512 units of 16 bits, holding the pictures,
// the textures (4, 8 or 16 bits a texel) and their color tables, as VramLayout places them.
// Every write records which 64 x 64 blocks it touched, for two things: the texture cache
// sees what changed, and snapshots copy only the blocks written since the last one and
// share the rest (copy-on-write).
//
// - write / read: a rectangle of units, row by row.
// - fill: one value over a rectangle (the GPU's fill, which no clip or mask stops).
// - copy: a rectangle to another place, correct when the two overlap.
// - upload(tex): writes a placed texture's texels, packed by depth, and its color table.
import { PolyTexture } from '../PolyTypes.js';
import { VRAM_HEIGHT, VRAM_WIDTH } from '../VramLayout.js';

const BLOCK = 64,
  BLOCKS_X = VRAM_WIDTH / BLOCK,
  BLOCKS = BLOCKS_X * (VRAM_HEIGHT / BLOCK);

// A rectangle's blocks, as indexes.
function blocksOf(x: number, y: number, w: number, h: number): number[] {
  const out: number[] = [];
  if (w <= 0 || h <= 0) return out;
  for (let by = y >> 6; by <= (y + h - 1) >> 6; by++)
    for (let bx = x >> 6; bx <= (x + w - 1) >> 6; bx++) out.push(by * BLOCKS_X + bx);
  return out;
}

// Throws unless the rectangle lies inside VRAM.
function checkRect(what: string, x: number, y: number, w: number, h: number): void {
  const ok = [x, y, w, h].every(Number.isInteger) && x >= 0 && y >= 0 && w >= 0 && h >= 0;
  if (!ok || x + w > VRAM_WIDTH || y + h > VRAM_HEIGHT)
    throw new RangeError(`${what}: ${w}x${h} at ${x},${y} is outside VRAM`);
}

class GpuVram {
  // The memory. Only the methods below write it, so every write is recorded (touch).
  private readonly mem = new Uint16Array(VRAM_WIDTH * VRAM_HEIGHT);
  // Counts writes; each block keeps the count of its last write, so a cache entry made at
  // count n is still good while none of its blocks was written after n.
  writes = 1;
  readonly written = new Uint32Array(BLOCKS);
  // Blocks written since the last snapshot.
  readonly dirty = new Uint8Array(BLOCKS).fill(1);

  // The memory, row by row, to read: writes go through write, fill, copy and upload.
  get units(): ArrayLike<number> {
    return this.mem;
  }

  // Records a write to a rectangle.
  touch(x: number, y: number, w: number, h: number): void {
    const n = ++this.writes;
    for (const b of blocksOf(x, y, w, h)) {
      this.written[b] = n;
      this.dirty[b] = 1;
    }
  }

  // True while no block of the rectangle was written after write count `since`.
  unchanged(x: number, y: number, w: number, h: number, since: number): boolean {
    for (const b of blocksOf(x, y, w, h)) if (this.written[b]! > since) return false;
    return true;
  }

  write(x: number, y: number, w: number, h: number, data: ArrayLike<number>): void {
    checkRect('VRAM write', x, y, w, h);
    if (data.length !== w * h)
      throw new RangeError(`VRAM write: ${data.length} units for ${w}x${h}`);
    const u = this.mem;
    for (let r = 0; r < h; r++)
      for (let i = 0, o = (y + r) * VRAM_WIDTH + x; i < w; i++)
        u[o + i] = data[r * w + i]! & 0xffff;
    this.touch(x, y, w, h);
  }

  read(x: number, y: number, w: number, h: number): Uint16Array {
    checkRect('VRAM read', x, y, w, h);
    const out = new Uint16Array(w * h);
    for (let r = 0; r < h; r++)
      out.set(this.mem.subarray((y + r) * VRAM_WIDTH + x, (y + r) * VRAM_WIDTH + x + w), r * w);
    return out;
  }

  fill(x: number, y: number, w: number, h: number, value: number): void {
    checkRect('VRAM fill', x, y, w, h);
    for (let r = 0; r < h; r++)
      this.mem.fill(value & 0xffff, (y + r) * VRAM_WIDTH + x, (y + r) * VRAM_WIDTH + x + w);
    this.touch(x, y, w, h);
  }

  copy(sx: number, sy: number, dx: number, dy: number, w: number, h: number): void {
    checkRect('VRAM copy source', sx, sy, w, h);
    checkRect('VRAM copy target', dx, dy, w, h);
    const from = this.read(sx, sy, w, h); // a copy first, so overlapping areas come out right
    for (let r = 0; r < h; r++)
      this.mem.set(from.subarray(r * w, r * w + w), (dy + r) * VRAM_WIDTH + dx);
    this.touch(dx, dy, w, h);
  }

  // Writes a texture placed by VramLayout: its texels packed four (4-bit), two (8-bit) or
  // one (direct) to a unit, a row of the full texel array per VRAM row, and for 4 and 8-bit
  // textures its color table.
  upload(tex: PolyTexture): void {
    const v = tex.vram;
    if (!v) throw new RangeError('upload: the texture has no VRAM place (VramLayout.place)');
    const depth = tex.depth ?? 4,
      per = depth === 4 ? 4 : depth === 8 ? 2 : 1,
      rowTexels = 1 << tex.shift,
      rows = Math.ceil(tex.texels.length / rowTexels),
      w = Math.ceil(rowTexels / per),
      data = new Uint16Array(w * rows),
      bits = 16 / per,
      t = tex.texels;
    for (let i = 0; i < t.length; i++) {
      const y = Math.trunc(i / rowTexels),
        x = i - y * rowTexels;
      data[y * w + Math.trunc(x / per)] =
        data[y * w + Math.trunc(x / per)]! | (t[i]! << ((x % per) * bits));
    }
    this.write(v.x, v.y, w, rows, data);
    if (depth !== 15) this.write(v.clutX, v.clutY, tex.clut.length, 1, tex.clut);
  }
}

export { GpuVram, blocksOf, checkRect, BLOCK, BLOCKS, BLOCKS_X };
