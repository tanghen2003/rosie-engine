import { Geometry } from './Geometry.js';
import { PolyTexture } from './PolyTypes.js';
type ObjOptions = {
    scale?: number;
    flipY?: boolean;
    uvSize?: number;
};
declare function parseObj(text: string, o?: ObjOptions): Geometry;
type QuantizeOptions = {
    colors?: 15 | 255 | 'direct';
};
declare function quantizeTexture(w: number, h: number, rgba: Uint8Array, o?: QuantizeOptions): PolyTexture;
export { parseObj, ObjOptions, quantizeTexture, QuantizeOptions };
