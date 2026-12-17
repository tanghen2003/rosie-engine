import { PolyTexture } from './PolyTypes.js';
type VramImage = {
    x: number;
    y: number;
    w: number;
    h: number;
    data: Uint16Array;
};
type Tim = {
    depth: 4 | 8 | 15;
    image: VramImage;
    clut: VramImage | null;
};
type VramTextureOptions = {
    x: number;
    y: number;
    u?: number;
    v?: number;
    w: number;
    h: number;
    depth: 4 | 8 | 15;
    clut?: Uint16Array;
};
declare function clutPosition(word: number): {
    x: number;
    y: number;
};
declare function clutWord(x: number, y: number): number;
declare function clutFromVram(img: VramImage, word: number, depth: 4 | 8): Uint16Array;
declare function textureFromVram(img: VramImage, o: VramTextureOptions): PolyTexture;
declare function readTim(bytes: Uint8Array): Tim;
declare function timTexture(tim: Tim, palette?: number): PolyTexture;
export { Tim, readTim, timTexture, VramImage, VramTextureOptions, clutPosition, clutWord, clutFromVram, textureFromVram, };
