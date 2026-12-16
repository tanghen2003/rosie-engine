type RuleMode = 'check' | 'enforce';
type StyleEffect = 'lineScroll' | 'paletteLines' | 'lineBackground' | 'affine' | 'colorMath' | 'brightness' | 'mosaic' | 'window' | 'frontLayer' | 'tileFlip';
type StyleDraw = 'tilemap' | 'sprite' | 'image' | 'text' | 'rect' | 'line';
declare const STYLE_DRAWS: readonly StyleDraw[];
declare const STYLE_EFFECTS: readonly StyleEffect[];
type Style = {
    resolution?: {
        mode: RuleMode;
        width?: number;
        height?: number;
        sizes?: readonly (readonly [number, number])[];
    };
    palette?: {
        mode: RuleMode;
        colors: readonly number[] | 'bgr555';
    };
    rotation?: RuleMode;
    scale?: RuleMode;
    alpha?: {
        mode: RuleMode;
        levels: readonly number[];
    };
    spritesPerLine?: {
        mode: RuleMode;
        limit: number;
        flicker?: boolean;
    };
    tileSize?: {
        mode: RuleMode;
        sizes: readonly number[];
    };
    colorsPerTile?: {
        mode: RuleMode;
        limit: number;
    };
    subPalettes?: {
        mode: RuleMode;
        count: number;
        size: number;
    };
    spritesPerFrame?: {
        mode: RuleMode;
        limit: number;
    };
    spriteSizes?: {
        mode: RuleMode;
        sizes: readonly (readonly [number, number])[];
        oneSize?: boolean;
    };
    tileCount?: {
        mode: 'check';
        limit: number;
        countEmpty?: boolean;
    };
    paletteBlock?: {
        mode: RuleMode;
        size: number;
    };
    backgroundLayers?: {
        mode: RuleMode;
        limit: number;
    };
    effects?: {
        mode: RuleMode;
        allowed: readonly StyleEffect[];
    };
    draws?: {
        mode: RuleMode;
        allowed: readonly StyleDraw[];
    };
    indexedArt?: RuleMode;
    tint?: RuleMode;
    spriteArea?: {
        mode: RuleMode;
        left: number;
        top: number;
    };
    onePalette?: 'check';
    paletteRanges?: {
        mode: 'check';
        tilemap?: readonly [number, number];
        sprite?: readonly [number, number];
    };
    scrollPlane?: {
        mode: 'check';
        width: number;
        height: number;
        block?: number;
    };
    clip?: {
        mode: 'check';
        lefts: readonly number[];
    };
};
type StyleRuleName = keyof Style;
type StyleViolation = {
    rule: StyleRuleName;
    count: number;
    message: string;
    x?: number;
    y?: number;
};
declare const STYLE_FREE: Style;
declare function checkOnly(style: Style): Style;
declare function styleReport(violations: readonly StyleViolation[]): string[];
declare const hex: (c: number) => string;
declare class PaletteMap {
    private readonly cache;
    private readonly colors;
    constructor(colors: readonly number[] | 'bgr555');
    map(c: number): number;
}
declare function checkStyleRules(style: Style): Style;
declare function resolutionAllows(r: NonNullable<Style['resolution']>, w: number, h: number): boolean;
declare function resolutionText(r: NonNullable<Style['resolution']>): string;
declare function nearestLevel(levels: readonly number[], a: number): number;
export { RuleMode, Style, StyleRuleName, StyleViolation, STYLE_FREE, StyleEffect, STYLE_EFFECTS, StyleDraw, STYLE_DRAWS, checkOnly, styleReport, PaletteMap, checkStyleRules, resolutionAllows, resolutionText, nearestLevel, hex, };
