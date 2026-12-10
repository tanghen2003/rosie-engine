// The virtual SNES a game presents to: picture unit, sound unit and a renderer.
// A GameModule's `present` receives this as its output.
//
// Snapshots hold everything that affects picture and sound: PPU memory and registers
// (HDMA included), audio state and `spriteLimit`.
import { RasterOutput, SnapshottableOutput, snapshotVersion } from '@rosie-engine/core';
import { VirtualSnesPpu, SNES_WIDTH, SNES_HEIGHT } from './VirtualSnesPpu.js';
import { VirtualSnesAudio } from './VirtualSnesAudio.js';
import { SnesRenderer, SnesRenderOptions } from './SnesRenderer.js';

const SNES_CONSOLE_SNAPSHOT_VERSION = 1;

class SnesConsole implements RasterOutput, SnapshottableOutput {
  readonly ppu = new VirtualSnesPpu();
  readonly audio = new VirtualSnesAudio();
  readonly renderer = new SnesRenderer();
  readonly frame = new Uint8ClampedArray(SNES_WIDTH * SNES_HEIGHT * 4);
  renderOptions: Omit<SnesRenderOptions, 'spriteLimit'> = {};
  // Hardware draws at most 32 sprites and 34 slivers per line; false lifts the limits.
  spriteLimit = true;

  // RasterOutput: the picture size, for hosts that draw any console the same way.
  readonly width = SNES_WIDTH;
  readonly height = SNES_HEIGHT;

  // Renders the current video state into `frame` (RGBA, 256x224).
  render(): Uint8ClampedArray {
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
    this.spriteLimit = s.spriteLimit;
  }
}

export { SNES_CONSOLE_SNAPSHOT_VERSION, SnesConsole };
