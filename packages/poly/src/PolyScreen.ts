// A game output for 32-bit style pictures: a Framebuffer15 that hosts read as RGBA (core's
// RasterOutput). The presenter is expected to redraw it every frame, so it keeps nothing
// that a snapshot would need.
import type { RasterOutput } from '@rosie-engine/core';
import { Framebuffer15 } from './Framebuffer15.js';

class PolyScreen implements RasterOutput {
  readonly fb: Framebuffer15;
  private readonly rgba: Uint8ClampedArray;

  constructor(
    readonly width = 320,
    readonly height = 240,
  ) {
    this.fb = new Framebuffer15(width, height);
    this.rgba = new Uint8ClampedArray(width * height * 4);
  }

  render(): Uint8ClampedArray {
    return this.fb.toRgba(this.rgba);
  }
}

export { PolyScreen };
