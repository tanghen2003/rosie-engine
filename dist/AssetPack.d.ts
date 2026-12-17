import { Image2d, ImageFrame, IndexedImage, Palette, Tileset } from './Image2d.js';
import { BitmapFont } from './BitmapFont.js';
declare const PACK_MAGIC = "R2DPACK1";
declare const PACK_VERSION = 1;
type PackFont = {
    image: string;
    width: number;
    height: number;
    chars: string;
    advance?: number;
    lineHeight?: number;
};
type AssetPackData = {
    images: Record<string, Image2d | IndexedImage>;
    palettes?: Record<string, number[]>;
    frames: Record<string, {
        image: string;
        sx: number;
        sy: number;
        w: number;
        h: number;
    }>;
    groups: Record<string, string[]>;
    fonts: Record<string, PackFont>;
    tilesets: Record<string, {
        image: string;
        size: number;
    }>;
};
declare function encodeAssetPack(data: AssetPackData): Uint8Array;
declare class AssetPack {
    private readonly images;
    private readonly paletteMap;
    private readonly frameMap;
    private readonly groupMap;
    private readonly fontMap;
    private readonly tilesetMap;
    constructor(data: AssetPackData);
    static decode(bytes: Uint8Array): AssetPack;
    get names(): {
        images: string[];
        frames: string[];
        groups: string[];
        fonts: string[];
        tilesets: string[];
        palettes: string[];
    };
    image(name: string): Image2d;
    indexed(name: string): IndexedImage;
    palette(name: string): Palette;
    frame(name: string): ImageFrame;
    group(name: string): ImageFrame[];
    font(name: string): BitmapFont;
    tileset(name: string): Tileset;
    private get;
}
export { AssetPack, AssetPackData, PackFont, encodeAssetPack, PACK_MAGIC, PACK_VERSION };
