import { Framebuffer15 } from './Framebuffer15.js';
import { PolyTexture } from './PolyTypes.js';
declare class RenderTarget {
    readonly fb: Framebuffer15;
    readonly texture: PolyTexture;
    constructor(width: number, height: number);
    capture(): PolyTexture;
}
export { RenderTarget };
