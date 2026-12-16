import { Image2d } from './Image2d.js';
declare function inflateZlib(data: Uint8Array, expected?: number): Uint8Array;
type DecodedPng = {
    width: number;
    height: number;
    rgba: Uint8Array;
};
declare function decodePng(bytes: Uint8Array): DecodedPng;
declare function imageFromPng(bytes: Uint8Array): Image2d;
export { decodePng, imageFromPng, inflateZlib, DecodedPng };
