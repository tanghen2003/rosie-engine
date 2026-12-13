// The virtual console a game presents to: video, audio, and a renderer for the frame.
// A GameModule's `present` receives this as its output.
//
// Snapshots hold everything that affects the picture and sound: PPU state (including
// scroll splits), APU state and `spriteLimit`. `renderOptions.scanlineScroll` is a callback
// and is not snapshotted; prefer `ppu.setScrollSplits`.
import { RasterOutput, SnapshottableOutput, snapshotVersion } from '@rosie-engine/core';
import { VirtualPpu, NesMirroring, PPU_HEIGHT, VirtualPpuOptions } from './VirtualPpu.js';
import { VirtualApu } from './VirtualApu.js';
import { PpuRenderer, PpuRenderOptions, SpriteLimit, spritesPerLineLimit } from './PpuRenderer.js';

type Rgb = readonly number[];

// Version 1 (0.10.0): `version` added.
const CONSOLE_SNAPSHOT_VERSION = 1;

class NesConsole implements RasterOutput, SnapshottableOutput {
  readonly ppu: VirtualPpu;
  readonly apu = new VirtualApu();
  readonly renderer = new PpuRenderer();
  readonly frame: Uint8ClampedArray;
  renderOptions: Omit<PpuRenderOptions, 'spriteLimit'> = {};
  // Hardware draws at most 8 sprites per line (true); false lifts the limit (less flicker);
  // a number allows that many per line (1..64), e.g. more for a wide picture.
  spriteLimit: SpriteLimit = true;
  // RasterOutput: the picture size, for hosts that draw any console the same way.
  // 256x240 unless `options` ask for a bigger picture (see VirtualPpu).
  readonly width: number;
  readonly height: number;

  // `systemPalette`: 64 colours, or 512 (eight emphasis sets of 64; see NesEmphasis).
  constructor(
    readonly systemPalette: readonly Rgb[],
    mirroring: NesMirroring = 'vertical',
    options: VirtualPpuOptions = {},
  ) {
    if (systemPalette.length < 64) throw new RangeError('system palette needs 64 colors');
    this.ppu = new VirtualPpu(mirroring, options);
    this.width = this.ppu.width;
    this.height = this.ppu.height;
    this.frame = new Uint8ClampedArray(this.width * this.height * 4);
  }

  // Where sprite 0 first hit the background in the last render() (or drawNesTo), or null.
  sprite0Hit: { x: number; y: number } | null = null;
  // The first line on which the hardware set the sprite overflow flag in the last render()
  // (or drawNesTo), or null. Computed with the hardware's 8 per line and its evaluation bug
  // whatever `spriteLimit` is; nesSpriteOverflow(ppu, 'ideal') gives the bug-free line.
  spriteOverflow: number | null = null;
  // Another way for render() to draw `frame` (useNesRender2d in @rosie-engine/nes/render2d
  // sets one), or null for the console's own renderer. Not part of snapshots.
  renderHook: ((frame: Uint8ClampedArray) => void) | null = null;

  // Renders the current video state into `frame` (RGBA, width x height).
  render(): Uint8ClampedArray {
    if (this.renderHook) {
      this.renderHook(this.frame);
      return this.frame;
    }
    this.renderer.render(this.ppu, this.systemPalette, this.frame, {
      ...this.renderOptions,
      spriteLimit: this.spriteLimit,
    });
    this.sprite0Hit = this.renderer.sprite0Hit;
    this.spriteOverflow = this.renderer.spriteOverflow;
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
    const limit = s.spriteLimit ?? true;
    spritesPerLineLimit(limit);
    this.spriteLimit = limit;
  }
}

// Copies a rendered frame to a 2D canvas context. Pass `height` for a picture taller than
// 240 lines; the width follows from the frame's size.
function blitFrame(
  ctx: { putImageData(image: ImageData, x: number, y: number): void },
  frame: Uint8ClampedArray,
  makeImage: (data: Uint8ClampedArray, w: number, h: number) => ImageData = (d, w, h) =>
    new ImageData(d as Uint8ClampedArray<ArrayBuffer>, w, h),
  height = PPU_HEIGHT,
): void {
  ctx.putImageData(makeImage(frame, frame.length / (4 * height), height), 0, 0);
}

export { CONSOLE_SNAPSHOT_VERSION, NesConsole, blitFrame };
