// The virtual console a game presents to: video, audio, and a renderer for the frame.
// A GameModule's `present` receives this as its output.
//
// Snapshots hold everything that affects the picture and sound: PPU state (including
// scroll splits), APU state and `spriteLimit`. `renderOptions.scanlineScroll` is a callback
// and is not snapshotted; prefer `ppu.setScrollSplits`.
import { RasterOutput, SnapshottableOutput, snapshotVersion } from '@rosie-engine/core';
import { VirtualPpu, NesMirroring, PPU_WIDTH, PPU_HEIGHT } from './VirtualPpu.js';
import { VirtualApu } from './VirtualApu.js';
import { PpuRenderer, PpuRenderOptions } from './PpuRenderer.js';

type Rgb = readonly number[];

// Version 1 (0.10.0): `version` added.
const CONSOLE_SNAPSHOT_VERSION = 1;

class NesConsole implements RasterOutput, SnapshottableOutput {
  readonly ppu: VirtualPpu;
  readonly apu = new VirtualApu();
  readonly renderer = new PpuRenderer();
  readonly frame = new Uint8ClampedArray(PPU_WIDTH * PPU_HEIGHT * 4);
  renderOptions: Omit<PpuRenderOptions, 'spriteLimit'> = {};
  // Hardware draws at most 8 sprites per line; false lifts the limit (less flicker).
  spriteLimit = true;

  constructor(
    readonly systemPalette: readonly Rgb[],
    mirroring: NesMirroring = 'vertical',
  ) {
    if (systemPalette.length < 64) throw new RangeError('system palette needs 64 colors');
    this.ppu = new VirtualPpu(mirroring);
  }

  // Renders the current video state into `frame` (RGBA, 256x240).
  // RasterOutput: the picture size, for hosts that draw any console the same way.
  readonly width = PPU_WIDTH;
  readonly height = PPU_HEIGHT;

  render(): Uint8ClampedArray {
    this.renderer.render(this.ppu, this.systemPalette, this.frame, {
      ...this.renderOptions,
      spriteLimit: this.spriteLimit,
    });
    return this.frame;
  }

  snapshot() {
    return {
      version: CONSOLE_SNAPSHOT_VERSION,
      ppu: this.ppu.snapshot(),
      apu: this.apu.snapshot(),
      spriteLimit: this.spriteLimit,
    };
  }
  // Snapshots from before `spriteLimit` was stored restore with the default (true);
  // snapshots from before versions (0.9.x and earlier) read as version 0, the same way.
  restore(data: unknown) {
    snapshotVersion(data, CONSOLE_SNAPSHOT_VERSION, 'console');
    const s = data as ReturnType<NesConsole['snapshot']>;
    this.ppu.restore(s.ppu);
    this.apu.restore(s.apu);
    this.spriteLimit = s.spriteLimit ?? true;
  }
}

// Copies a rendered frame to a 2D canvas context.
function blitFrame(
  ctx: { putImageData(image: ImageData, x: number, y: number): void },
  frame: Uint8ClampedArray,
  makeImage: (data: Uint8ClampedArray, w: number, h: number) => ImageData = (d, w, h) =>
    new ImageData(d as Uint8ClampedArray<ArrayBuffer>, w, h),
): void {
  ctx.putImageData(makeImage(frame, PPU_WIDTH, PPU_HEIGHT), 0, 0);
}

export { CONSOLE_SNAPSHOT_VERSION, NesConsole, blitFrame };
