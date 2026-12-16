import { SpriteBuffer } from './SpriteBuffer.js';
import { PlaneLayer } from './PlaneTypes.js';
type SpriteOptions = Omit<PlaneLayer, 'priority' | 'mix'> & {
    priority: number | readonly number[];
    mix?: number | readonly (number | null)[];
};
type SpriteLayer = {
    options: PlaneLayer;
    line: (y: number, out: Int32Array) => void;
};
declare function checkSprites(o: SpriteOptions): void;
declare function spriteLayers(fb: SpriteBuffer, o: SpriteOptions, lut: Int32Array): SpriteLayer[];
export { SpriteOptions, SpriteLayer, checkSprites, spriteLayers };
