import { Geometry, PolyTexture } from '@rosie-engine/poly';
import { QuadTexture } from './QuadTypes.js';
type BakedTextures = {
    textures: (QuadTexture | null)[];
    count: number;
    bytes: number;
};
declare function bakeTextures(geometry: Geometry, map: PolyTexture): BakedTextures;
export { bakeTextures, BakedTextures };
