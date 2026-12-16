import { Framebuffer15 } from './Framebuffer15.js';
import { PolyMode, PolyTexture, PolyVertex, SemiMode } from './PolyTypes.js';
type Color = readonly number[];
type SpriteOptions = {
    u?: number;
    v?: number;
    w?: number;
    h?: number;
    flipX?: boolean;
    flipY?: boolean;
    color?: Color;
    fill?: number;
    semi?: SemiMode;
};
declare function sprite(fb: Framebuffer15, tex: PolyTexture, x: number, y: number, o?: SpriteOptions): void;
type TransformOptions = Omit<SpriteOptions, 'flipX' | 'flipY'> & {
    angle?: number;
    scaleX?: number;
    scaleY?: number;
    pivotX?: number;
    pivotY?: number;
};
declare function transformSprite(fb: Framebuffer15, tex: PolyTexture, x: number, y: number, o?: TransformOptions): void;
declare function line(fb: Framebuffer15, x0: number, y0: number, x1: number, y1: number, a: Color, b?: Color, semi?: SemiMode): void;
declare function polyline(fb: Framebuffer15, points: readonly (readonly number[])[], colors: Color | readonly Color[], semi?: SemiMode): void;
declare function quad2d(fb: Framebuffer15, corners: readonly PolyVertex[], mode: PolyMode, tex?: PolyTexture, semi?: SemiMode, split?: 'fan' | 'hardware'): void;
export { sprite, transformSprite, line, polyline, quad2d, SpriteOptions, TransformOptions };
