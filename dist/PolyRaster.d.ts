import { Framebuffer15 } from './Framebuffer15.js';
import { PolyMode, PolyTexture, PolyVertex, SemiMode } from './PolyTypes.js';
declare function triangle(fb: Framebuffer15, mode: PolyMode, a: PolyVertex, b: PolyVertex, c: PolyVertex, tex?: PolyTexture, semi?: SemiMode): void;
type TextureOptions = {
    semi?: readonly number[] | 'all';
};
declare function polyTexture(w: number, h: number, texels: Uint8Array, colors: readonly (readonly number[])[], o?: TextureOptions): PolyTexture;
declare function directTexture(w: number, h: number, texels: Uint16Array): PolyTexture;
declare function subTexture(tex: PolyTexture, x: number, y: number, w: number, h: number): PolyTexture;
declare function semiTexture(tex: PolyTexture): PolyTexture;
export { triangle, polyTexture, directTexture, subTexture, semiTexture, TextureOptions };
