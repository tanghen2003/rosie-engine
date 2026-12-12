// @ts-check
// The game's output: a 320x240 BGR555 framebuffer, read by hosts as RGBA (core's
// RasterOutput). The presenter redraws every frame, so there is nothing to snapshot.
import { Framebuffer } from '../render3d/raster.mjs';

class Screen {
  constructor() {
    this.width = 320;
    this.height = 240;
    this.fb = new Framebuffer(this.width, this.height);
    this.rgba = new Uint8ClampedArray(this.width * this.height * 4);
  }
  render() {
    return this.fb.toRgba(this.rgba);
  }
}

export { Screen };
