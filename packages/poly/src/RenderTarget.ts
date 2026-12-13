// A picture that can be drawn into and then used as a texture: mirrors, security monitors,
// reflections. Render a scene into `fb`, call capture(), and put `texture` on a material.
// The texture is a copy (direct color), so drawing into fb again does not change it until
// the next capture. Black becomes the darkest red, as color 0 would be transparent.
import { Framebuffer15 } from './Framebuffer15.js';
import { PolyTexture } from './PolyTypes.js';
import { directTexture } from './PolyRaster.js';

class RenderTarget {
  readonly fb: Framebuffer15;
  readonly texture: PolyTexture;

  constructor(width: number, height: number) {
    this.texture = directTexture(width, height, new Uint16Array(width * height));
    this.fb = new Framebuffer15(width, height);
  }

  // Copies the picture into the texture.
  capture(): PolyTexture {
    const src = this.fb.pixels,
      dst = this.texture.texels;
    for (let i = 0; i < src.length; i++) dst[i] = src[i]! || 1;
    return this.texture;
  }
}

export { RenderTarget };
