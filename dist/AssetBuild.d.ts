import { Image2d } from './Image2d.js';
import { AssetPackData } from './AssetPack.js';
type StyleRules = {
    colorsPerSprite?: number;
    tileSize?: number;
    alpha?: 'any' | 'binary';
    palette?: string[];
};
type ImageSpec = {
    file: string;
    frames?: {
        width: number;
        height: number;
        names?: string[];
        count?: number;
    };
    tileset?: number;
    font?: {
        width: number;
        height: number;
        chars: string;
        advance?: number;
        lineHeight?: number;
    };
    indexed?: string;
    style?: StyleRules | false;
};
type AssetSpec = {
    style?: StyleRules;
    images: Record<string, ImageSpec>;
    palettes?: Record<string, string[]>;
};
type StyleRule = 'colorsPerSprite' | 'tileSize' | 'alpha' | 'palette';
type StyleProblem = {
    image: string;
    file: string;
    region: string;
    x: number;
    y: number;
    w: number;
    h: number;
    rule: StyleRule;
    message: string;
};
type Region = {
    label: string;
    x: number;
    y: number;
    w: number;
    h: number;
};
declare function checkStyle(image: Image2d, regions: Region[], rules: StyleRules, where: {
    image: string;
    file: string;
}): StyleProblem[];
declare function buildAssetPack(spec: AssetSpec, readFile: (path: string) => Uint8Array): {
    bytes: Uint8Array;
    data: AssetPackData;
    problems: StyleProblem[];
};
export { buildAssetPack, checkStyle, AssetSpec, ImageSpec, StyleRules, StyleRule, StyleProblem };
