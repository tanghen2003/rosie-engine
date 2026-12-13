// A 32-bit era console's picture side as a game output (core's RasterOutput and
// SnapshottableOutput): a VirtualGpu with one or two pictures at the top left of VRAM, as
// VramLayout.framebuffers places them. Each frame the presenter calls begin(), draws into
// the Framebuffer15 it returns (renderer.render, sprites, text) and calls end(), which
// shows that picture; with `double`, the next frame draws into the other one.
//
// Snapshots hold VRAM without the pictures (they are drawn again every frame), unless
// `keepPictures` is set for a game that draws only changes.
import type { RasterOutput, SnapshottableOutput } from '@rosie-engine/core';
import { snapshotVersion } from '@rosie-engine/core';
import { Framebuffer15 } from '../Framebuffer15.js';
import { VramLayout } from '../VramLayout.js';
import { GpuRect, VirtualGpu } from './VirtualGpu.js';

const CONSOLE_SNAPSHOT_VERSION = 1;

type PolyConsoleOptions = {
  width?: number; // default 320
  height?: number; // default 240
  double?: boolean; // two pictures, drawn in turn
  keepPictures?: boolean; // snapshots keep the pictures too
};

class PolyConsole implements RasterOutput, SnapshottableOutput {
  readonly gpu = new VirtualGpu();
  readonly width: number;
  readonly height: number;
  readonly keepPictures: boolean;
  // The pictures' rectangles in VRAM.
  readonly pictures: readonly GpuRect[];
  private next = 0;

  constructor(o: PolyConsoleOptions = {}) {
    this.width = o.width ?? 320;
    this.height = o.height ?? 240;
    this.keepPictures = !!o.keepPictures;
    this.pictures = new VramLayout()
      .framebuffers(this.width, this.height, { double: !!o.double })
      .map(([x, y]) => ({ x, y, w: this.width, h: this.height }));
    const p = this.pictures[0]!;
    this.gpu.setDisplay(p.x, p.y, p.w, p.h);
  }

  // A VramLayout with the pictures reserved, to place this game's textures.
  layout(): VramLayout {
    const l = new VramLayout();
    l.framebuffers(this.width, this.height, { double: this.pictures.length > 1 });
    return l;
  }

  // Opens the next picture for drawing.
  begin(): Framebuffer15 {
    const p = this.pictures[this.next]!;
    return this.gpu.begin(p.x, p.y, p.w, p.h);
  }

  // Closes the picture and shows it.
  end(): void {
    const p = this.pictures[this.next]!;
    this.gpu.end();
    this.gpu.setDisplay(p.x, p.y, p.w, p.h);
    this.next = (this.next + 1) % this.pictures.length;
  }

  render(): Uint8ClampedArray {
    return this.gpu.picture();
  }

  snapshot() {
    return {
      version: CONSOLE_SNAPSHOT_VERSION,
      gpu: this.gpu.snapshot(this.keepPictures ? [] : this.pictures),
      next: this.next,
    };
  }

  restore(data: unknown): void {
    snapshotVersion(data, CONSOLE_SNAPSHOT_VERSION, 'poly console');
    const s = data as ReturnType<PolyConsole['snapshot']>;
    if (!Number.isInteger(s.next) || s.next < 0 || s.next >= this.pictures.length)
      throw new RangeError(`poly console snapshot picture ${String(s.next)}`);
    this.gpu.restore(s.gpu);
    this.next = s.next;
  }
}

export { PolyConsole, PolyConsoleOptions };
