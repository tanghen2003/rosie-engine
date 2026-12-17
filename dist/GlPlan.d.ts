import { Image2d, IndexedImage } from './Image2d.js';
import { Clip, StageFrame, TilemapCommand } from './Stage.js';
declare const IMAGE_FLOATS = 16;
declare const RECT_FLOATS = 8;
type GlOp = {
    op: 'images';
    image: Image2d | IndexedImage;
    palette: {
        colors: Uint32Array;
        limit: number;
    } | null;
    clip: Clip;
    count: number;
    data: Float32Array;
    live: boolean;
} | {
    op: 'tilemap';
    command: TilemapCommand;
} | {
    op: 'rects';
    clip: Clip;
    count: number;
    data: Float32Array;
};
declare function planFrame(frame: StageFrame): GlOp[];
export { GlOp, IMAGE_FLOATS, RECT_FLOATS, planFrame };
