// The virtual SNES a game presents to: picture unit, sound unit and a renderer.
// A GameModule's `present` receives this as its output.
//
// Snapshots hold everything that affects picture and sound: PPU memory and registers
// (HDMA included), audio state, `spriteLimit` and (when not the default) `spriteDropOrder`.
import { RasterOutput, SnapshottableOutput, snapshotVersion } from '@rosie-engine/core';
import { VirtualSnesPpu, VirtualSnesPpuOptions } from './VirtualSnesPpu.js';
import { VirtualSnesAudio } from './VirtualSnesAudio.js';
import {
  SnesRenderer,
  SnesRenderOptions,
  SnesSpriteLimit,
  SnesSpriteDropOrder,
  snesLineLimits,
} from './SnesRenderer.js';

const SNES_CONSOLE_SNAPSHOT_VERSION = 1;

type SnesConsoleSnapshot = {
  version: number;
  ppu: ReturnType<VirtualSnesPpu['snapshot']>;
  audio: ReturnType<VirtualSnesAudio['snapshot']>;
  spriteLimit: SnesSpriteLimit;
  spriteDropOrder?: SnesSpriteDropOrder;
};

class SnesConsole implements RasterOutput, SnapshottableOutput {
  readonly ppu: VirtualSnesPpu;
  readonly audio = new VirtualSnesAudio();
  readonly renderer = new SnesRenderer();
  readonly frame: Uint8ClampedArray;
  renderOptions: Omit<SnesRenderOptions, 'spriteLimit' | 'spriteDropOrder'> = {};
  // Hardware draws at most 32 sprites and 34 slivers per line (true); false lifts the
  // limits; a number n allows n sprites per line (and slivers to match), e.g. more for a
  // wide picture.
  spriteLimit: SnesSpriteLimit = true;
  // Which slivers a line over the sliver limit loses: 'rosie' (default) keeps the front
  // sprites whole, 'hardware' keeps the back ones as the PPU does.
  spriteDropOrder: SnesSpriteDropOrder = 'rosie';

  // RasterOutput: the picture size, for hosts that draw any console the same way.
  // 256x224 unless `options` ask for a bigger picture (see VirtualSnesPpu); twice as wide
  // with `hires`, twice as tall with `interlace`.
  readonly width: number;
  readonly height: number;
  // Width / height of one output pixel: 0.5 with `hires` (half as wide as tall), 2 with
  // `interlace`, 1 with both or neither. A host can scale the picture by it.
  readonly pixelAspect: number;

  constructor(options: VirtualSnesPpuOptions = {}) {
    this.ppu = new VirtualSnesPpu(options);
    this.width = this.ppu.hires ? this.ppu.width * 2 : this.ppu.width;
    this.height = this.ppu.interlace ? this.ppu.height * 2 : this.ppu.height;
    this.pixelAspect = (this.ppu.hires ? 0.5 : 1) * (this.ppu.interlace ? 2 : 1);
    this.frame = new Uint8ClampedArray(this.width * this.height * 4);
  }

  // Another way for render() to draw `frame` (useSnesRender2d in @rosie-engine/snes/render2d
  // sets one), or null for the console's own renderer. Not part of snapshots.
  renderHook: ((frame: Uint8ClampedArray) => void) | null = null;

  // Renders the current video state into `frame` (RGBA, width x height).
  render(): Uint8ClampedArray {
    if (this.renderHook) {
      this.renderHook(this.frame);
      return this.frame;
    }
    this.renderer.render(this.ppu, this.frame, {
      ...this.renderOptions,
      spriteLimit: this.spriteLimit,
      spriteDropOrder: this.spriteDropOrder,
    });
    return this.frame;
  }

  snapshot(): SnesConsoleSnapshot {
    const s: SnesConsoleSnapshot = {
      version: SNES_CONSOLE_SNAPSHOT_VERSION,
      ppu: this.ppu.snapshot(),
      audio: this.audio.snapshot(),
      spriteLimit: this.spriteLimit,
    };
    // Left out at the default so existing snapshots and their hashes stay as they were.
    if (this.spriteDropOrder !== 'rosie') s.spriteDropOrder = this.spriteDropOrder;
    return s;
  }
  restore(data: unknown) {
    snapshotVersion(data, SNES_CONSOLE_SNAPSHOT_VERSION, 'SNES console');
    const s = data as SnesConsoleSnapshot;
    const order = s.spriteDropOrder ?? 'rosie';
    if (order !== 'rosie' && order !== 'hardware')
      throw new RangeError(`sprite drop order ${String(order)}`);
    this.ppu.restore(s.ppu);
    this.audio.restore(s.audio);
    snesLineLimits(s.spriteLimit);
    this.spriteLimit = s.spriteLimit;
    this.spriteDropOrder = order;
  }
}

export { SNES_CONSOLE_SNAPSHOT_VERSION, SnesConsoleSnapshot, SnesConsole };
