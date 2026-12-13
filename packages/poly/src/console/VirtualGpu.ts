// A 32-bit era GPU as a virtual device: its video memory (GpuVram), the picture being
// drawn (the draw area), the one shown (the display area), dithering and the mask bit.
// Drawing uses the same functions as the direct path, on a Framebuffer15 that stands for
// the draw area: begin() reads the area out of VRAM, end() writes it back. While it is
// open, textures come from VRAM through the texture cache (GpuTextures), so a texture or
// color table written to VRAM shows from the next primitive on, and the mask bit
// (GpuMask) applies to every primitive.
//
// - upload, write, fill, copy: VRAM commands; on the open draw area they see and change
//   the picture as drawn so far.
// - flush: settles the mask of the last primitive drawn. With a mask in use, the picture's
//   pixels are exact after the next primitive, end(), picture(), read() or flush().
// - setDisplay: the rectangle picture() shows; picture() converts it to RGBA.
// - snapshot / restore: VRAM in 64 x 64 blocks, copy-on-write: each snapshot copies the
//   blocks written since the last one and shares the rest; blocks inside `skip`
//   rectangles (pictures redrawn every frame) are left out. The sharing is between the
//   arrays this GPU made: a snapshot that went through structuredClone or JSON (as a
//   harness or a save file keeps them) holds copies of every block, and after restoring
//   one the next snapshots share the restored copies. restore() during a frame drops the
//   open draw area and what was drawn into it.
import { snapshotVersion } from '@rosie-engine/core';
import { Framebuffer15 } from '../Framebuffer15.js';
import { GpuHooks, PolyTexture } from '../PolyTypes.js';
import { VRAM_HEIGHT, VRAM_WIDTH } from '../VramLayout.js';
import { GpuMask } from './GpuMask.js';
import { GpuTextures } from './GpuTextures.js';
import { BLOCK, BLOCKS, BLOCKS_X, GpuVram, checkRect } from './GpuVram.js';

const GPU_SNAPSHOT_VERSION = 1;

type GpuRect = { x: number; y: number; w: number; h: number };
// A block's units (64 x 64, row by row), 0 when every unit is 0, or null when left out.
type GpuBlock = number[] | 0 | null;
type GpuSnapshot = {
  version: number;
  blocks: GpuBlock[];
  display: GpuRect;
  // Written only when not the default (off, on, off).
  maskSet?: boolean;
  maskCheck?: boolean;
  dither?: boolean;
};

const overlaps = (a: GpuRect, x: number, y: number, w: number, h: number) =>
  x < a.x + a.w && a.x < x + w && y < a.y + a.h && a.y < y + h;

class VirtualGpu {
  readonly vram = new GpuVram();
  readonly textures = new GpuTextures(this.vram);
  display: GpuRect = { x: 0, y: 0, w: 320, h: 240 };
  dither = true;
  private maskSet = false;
  private maskCheck = false;
  // The open draw area, its picture and its mask.
  private area: GpuRect | null = null;
  private fb: Framebuffer15 | null = null;
  private mask: GpuMask | null = null;
  // The last snapshot's blocks, shared with the next one where nothing changed.
  private saved: GpuBlock[] = new Array<GpuBlock>(BLOCKS).fill(null);
  private rgba = new Uint8ClampedArray(0);
  // The draw area's units, reused by store.
  private out = new Uint16Array(0);

  constructor() {
    this.textures.sync = (x, y, w, h) => this.sync(x, y, w, h);
  }

  // Opens a w x h draw area at (x, y): a Framebuffer15 holding the picture there, to draw
  // into with the usual functions until end().
  begin(x: number, y: number, w: number, h: number): Framebuffer15 {
    checkRect('draw area', x, y, w, h);
    if (w < 1 || h < 1) throw new RangeError(`draw area ${w}x${h}`);
    this.end();
    if (!this.fb || this.fb.width !== w || this.fb.height !== h) {
      this.fb = new Framebuffer15(w, h);
      this.mask = new GpuMask(this.fb);
    }
    const fb = this.fb,
      mask = this.mask!;
    this.area = { x, y, w, h };
    this.load();
    fb.resetClip();
    fb.resetCounts();
    fb.dither = this.dither;
    [mask.set, mask.check] = [this.maskSet, this.maskCheck];
    const hooks: GpuHooks = {
      texture: (t) => this.textures.texture(t),
      area: (x0, y0, x1, y1) => mask.area(x0, y0, x1, y1),
      fill: (x0, y0, x1, y1) => mask.fill(x0, y0, x1, y1),
    };
    fb.gpu = hooks;
    return fb;
  }

  // Writes the open draw area back to VRAM and closes it.
  end(): void {
    if (!this.area) return;
    this.store();
    this.fb!.gpu = null;
    this.area = null;
  }

  // Settles the last primitive's mask, so the open picture's pixels are exact.
  flush(): void {
    if (this.area) this.mask!.flush();
  }

  // The mask bit: `set` gives every pixel drawn the bit, `check` leaves pixels with it.
  setMask(set: boolean, check: boolean): void {
    [this.maskSet, this.maskCheck] = [set, check];
    if (this.mask && this.area) {
      this.mask.flush();
      [this.mask.set, this.mask.check] = [set, check];
    }
  }

  setDisplay(x: number, y: number, w: number, h: number): void {
    checkRect('display area', x, y, w, h);
    if (w < 1 || h < 1) throw new RangeError(`display area ${w}x${h}`);
    this.display = { x, y, w, h };
  }

  upload(tex: PolyTexture): void {
    const v = tex.vram;
    if (!v) throw new RangeError('upload: the texture has no VRAM place (VramLayout.place)');
    this.command(0, 0, VRAM_WIDTH, VRAM_HEIGHT, () => this.vram.upload(tex));
  }
  write(x: number, y: number, w: number, h: number, data: ArrayLike<number>): void {
    this.command(x, y, w, h, () => this.vram.write(x, y, w, h, data));
  }
  fill(x: number, y: number, w: number, h: number, color: number): void {
    this.command(x, y, w, h, () => this.vram.fill(x, y, w, h, color));
  }
  copy(sx: number, sy: number, dx: number, dy: number, w: number, h: number): void {
    this.sync(sx, sy, w, h);
    this.command(dx, dy, w, h, () => this.vram.copy(sx, sy, dx, dy, w, h));
  }
  read(x: number, y: number, w: number, h: number): Uint16Array {
    this.sync(x, y, w, h);
    return this.vram.read(x, y, w, h);
  }

  // The display area as RGBA (bit 15 ignored).
  picture(): Uint8ClampedArray {
    const d = this.display;
    this.sync(d.x, d.y, d.w, d.h);
    if (this.rgba.length !== d.w * d.h * 4) this.rgba = new Uint8ClampedArray(d.w * d.h * 4);
    const u = this.vram.units,
      out = this.rgba;
    for (let y = 0; y < d.h; y++)
      for (
        let x = 0, i = (d.y + y) * VRAM_WIDTH + d.x, o = y * d.w * 4;
        x < d.w;
        x++, i++, o += 4
      ) {
        const c = u[i]!,
          r = c & 31,
          g = (c >> 5) & 31,
          b = (c >> 10) & 31;
        out[o] = (r << 3) | (r >> 2);
        out[o + 1] = (g << 3) | (g >> 2);
        out[o + 2] = (b << 3) | (b >> 2);
        out[o + 3] = 255;
      }
    return out;
  }

  snapshot(skip: readonly GpuRect[] = []): GpuSnapshot {
    if (this.area) this.store();
    const v = this.vram,
      blocks = this.saved.slice();
    for (let b = 0; b < BLOCKS; b++) {
      const bx = (b % BLOCKS_X) * BLOCK,
        by = Math.trunc(b / BLOCKS_X) * BLOCK;
      if (skip.some((r) => inside(r, bx, by))) blocks[b] = null;
      else if (v.dirty[b] || blocks[b] === null) blocks[b] = blockOf(v.units, bx, by);
      v.dirty[b] = 0;
    }
    this.saved = blocks;
    const s: GpuSnapshot = {
      version: GPU_SNAPSHOT_VERSION,
      blocks: blocks.slice(),
      display: { ...this.display },
    };
    if (this.maskSet) s.maskSet = true;
    if (this.maskCheck) s.maskCheck = true;
    if (!this.dither) s.dither = false;
    return s;
  }

  restore(data: unknown): void {
    snapshotVersion(data, GPU_SNAPSHOT_VERSION, 'GPU');
    const s = data as GpuSnapshot;
    if (!Array.isArray(s.blocks) || s.blocks.length !== BLOCKS)
      throw new RangeError('GPU snapshot blocks');
    this.area = null;
    if (this.fb) this.fb.gpu = null;
    const v = this.vram;
    s.blocks.forEach((blk, b) => {
      if (blk === null) return;
      const bx = (b % BLOCKS_X) * BLOCK,
        by = Math.trunc(b / BLOCKS_X) * BLOCK;
      if (blk === 0) v.fill(bx, by, BLOCK, BLOCK, 0);
      else v.write(bx, by, BLOCK, BLOCK, blk);
    });
    v.touch(0, 0, VRAM_WIDTH, VRAM_HEIGHT); // every cached texture is read again
    s.blocks.forEach((blk, b) => (v.dirty[b] = blk === null ? 1 : 0));
    this.saved = s.blocks.slice();
    const d = s.display;
    this.setDisplay(d.x, d.y, d.w, d.h);
    this.setMask(!!s.maskSet, !!s.maskCheck);
    this.dither = s.dither ?? true;
  }

  // Runs a VRAM command on (x, y, w, h); on the open draw area it sees the picture drawn so
  // far, and drawing goes on from what it leaves.
  private command(x: number, y: number, w: number, h: number, run: () => void): void {
    const open = this.area && overlaps(this.area, x, y, w, h);
    if (open) this.store();
    run();
    if (open) this.load();
  }

  // Before VRAM is read at (x, y, w, h): the open draw area there goes to VRAM first.
  private sync(x: number, y: number, w: number, h: number): void {
    if (this.area && overlaps(this.area, x, y, w, h)) this.store();
  }

  // Reads the draw area from VRAM into the picture and its mask.
  private load(): void {
    const a = this.area!,
      p = this.fb!.pixels,
      u = this.vram.units;
    this.mask!.flush();
    for (let y = 0; y < a.h; y++)
      for (let x = 0, i = (a.y + y) * VRAM_WIDTH + a.x; x < a.w; x++, i++)
        p[y * a.w + x] = u[i]! & 0x7fff;
    this.mask!.load(u, a.y * VRAM_WIDTH + a.x, VRAM_WIDTH);
  }

  // Writes the picture and its mask to the draw area in VRAM.
  private store(): void {
    const a = this.area!,
      p = this.fb!.pixels,
      bits = this.mask!.bits;
    this.mask!.flush();
    if (this.out.length !== p.length) this.out = new Uint16Array(p.length);
    const out = this.out;
    for (let i = 0; i < p.length; i++) out[i] = p[i]! | (bits[i]! << 15);
    this.vram.write(a.x, a.y, a.w, a.h, out);
  }
}

// True when the 64 x 64 block at (bx, by) lies inside rectangle r.
const inside = (r: GpuRect, bx: number, by: number) =>
  bx >= r.x && by >= r.y && bx + BLOCK <= r.x + r.w && by + BLOCK <= r.y + r.h;

// A copy of the block at (bx, by), or 0 when it is all zeros.
function blockOf(u: ArrayLike<number>, bx: number, by: number): GpuBlock {
  const out = new Array<number>(BLOCK * BLOCK);
  let any = 0;
  for (let r = 0; r < BLOCK; r++)
    for (let i = 0, o = (by + r) * VRAM_WIDTH + bx; i < BLOCK; i++)
      any |= out[r * BLOCK + i] = u[o + i]!;
  return any ? out : 0;
}

export { VirtualGpu, GpuRect, GpuBlock, GpuSnapshot };
