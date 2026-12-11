// The virtual SNES a game presents to: picture unit, sound unit and a renderer.
// A GameModule's `present` receives this as its output.
//
// Snapshots hold everything that affects picture and sound: PPU memory and registers
// (HDMA included), audio state and `spriteLimit`.
import { RasterOutput, SnapshottableOutput, snapshotVersion } from '@rosie-engine/core';
import { VirtualSnesPpu, VirtualSnesPpuOptions } from './VirtualSnesPpu.js';
import { VirtualSnesAudio } from './VirtualSnesAudio.js';
import {
  SnesRenderer,
  SnesRenderOptions,
  SnesSpriteLimit,
  snesLineLimits,
} from './SnesRenderer.js';
import { SnesStageDraw } from './SnesStage.js';
import { Stage } from '@rosie-engine/render2d';

const SNES_CONSOLE_SNAPSHOT_VERSION = 1;

class SnesConsole implements RasterOutput, SnapshottableOutput {
  readonly ppu: VirtualSnesPpu;
  readonly audio = new VirtualSnesAudio();
  readonly renderer = new SnesRenderer();
  readonly frame: Uint8ClampedArray;
  renderOptions: Omit<SnesRenderOptions, 'spriteLimit'> = {};
  // Hardware draws at most 32 sprites and 34 slivers per line (true); false lifts the
  // limits; a number n allows n sprites per line (and slivers to match), e.g. more for a
  // wide picture.
  spriteLimit: SnesSpriteLimit = true;

  // RasterOutput: the picture size, for hosts that draw any console the same way.
  // 256x224 unless `options` ask for a bigger picture (see VirtualSnesPpu).
  readonly width: number;
  readonly height: number;

  constructor(options: VirtualSnesPpuOptions = {}) {
    this.ppu = new VirtualSnesPpu(options);
    this.width = this.ppu.width;
    this.height = this.ppu.height;
    this.frame = new Uint8ClampedArray(this.width * this.height * 4);
  }

  // Draws the current video state into a render2d Stage (the PPU's size) as Stage
  // commands: the same pixels as render(), mixable with other render2d drawing. Call it
  // between stage.begin() and stage.render(); see SnesStage.ts. `layer` moves its commands.
  drawTo(stage: Stage, o: { layer?: number } = {}): void {
    this.stageDraw.draw(this.ppu, stage, {
      hideLayers: this.renderOptions.hideLayers,
      spriteLimit: this.spriteLimit,
      ...o,
    });
  }
  // drawTo's translation (its droppedSprites: sprites the last drawTo left out).
  readonly stageDraw = new SnesStageDraw();

  // How render() draws: 'ppu' (the console's own renderer, default) or 'render2d'
  // (drawTo into a Stage of the console's size: the same pixels). Not part of snapshots.
  renderPath: 'ppu' | 'render2d' = 'ppu';
  private stage: Stage | null = null;

  // Renders the current video state into `frame` (RGBA, width x height).
  render(): Uint8ClampedArray {
    if (this.renderPath === 'render2d') {
      const stage = (this.stage ??= new Stage(this.width, this.height));
      stage.begin();
      this.drawTo(stage);
      this.frame.set(stage.render());
      return this.frame;
    }
    this.renderer.render(this.ppu, this.frame, {
      ...this.renderOptions,
      spriteLimit: this.spriteLimit,
    });
    return this.frame;
  }

  snapshot() {
    return {
      version: SNES_CONSOLE_SNAPSHOT_VERSION,
      ppu: this.ppu.snapshot(),
      audio: this.audio.snapshot(),
      spriteLimit: this.spriteLimit,
    };
  }
  restore(data: unknown) {
    snapshotVersion(data, SNES_CONSOLE_SNAPSHOT_VERSION, 'SNES console');
    const s = data as ReturnType<SnesConsole['snapshot']>;
    this.ppu.restore(s.ppu);
    this.audio.restore(s.audio);
    snesLineLimits(s.spriteLimit);
    this.spriteLimit = s.spriteLimit;
  }
}

export { SNES_CONSOLE_SNAPSHOT_VERSION, SnesConsole };
