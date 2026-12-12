import { Palette } from './Image2d.js';
import { WindowUse, Win, PaletteLines, RowColors, TilemapCommand } from './StageFrame.js';
declare const COORD_LIMIT: number;
declare const LAYER_LIMIT: number;
type LayerOption = {
    layer?: number;
    screen?: 'main' | 'sub' | 'both';
    math?: boolean;
    mosaic?: number;
    window?: WindowUse;
};
type WindowSpan = {
    left: number;
    right: number;
};
type WindowMode = 'never' | 'inside' | 'outside' | 'always';
declare const LOGICS: string[];
declare function checkWindow(o: WindowUse | undefined, name: string): Win | null;
declare function windowMode(v: string | undefined, name: string): number;
type CompositeOptions = {
    math?: {
        mode?: 'add' | 'subtract';
        half?: boolean;
        with?: 'sub' | 'fixed';
        fixed?: number;
        fixedLines?: ArrayLike<number>;
        background?: boolean;
    } | null;
    brightness?: number | ArrayLike<number>;
    bits?: 5 | 8;
    colorWindow?: WindowUse & {
        clip?: WindowMode;
        prevent?: WindowMode;
    };
};
type ImageOptions = LayerOption & {
    flipX?: boolean;
    flipY?: boolean;
    alpha?: number;
    tint?: number;
    angle?: number;
    scale?: number;
    sprite?: boolean;
    palette?: Palette;
    paletteOffset?: number;
    paletteLines?: PaletteLines;
    live?: boolean;
};
type TextOptions = LayerOption & {
    alpha?: number;
    tint?: number;
};
type OutputOptions = ImageOptions;
type ShapeOptions = LayerOption & {
    alpha?: number;
};
type TilemapOptions = LayerOption & {
    scrollX?: number;
    scrollY?: number;
    wrap?: boolean | 'x' | 'y';
    parallax?: number;
    palette?: Palette;
    paletteOffset?: number;
    paletteSize?: number;
    frontLayer?: number;
    paletteLines?: PaletteLines;
    lineScrollX?: ArrayLike<number>;
    lineScrollY?: ArrayLike<number>;
    affine?: Affine;
    affineLines?: ArrayLike<readonly [number, number, number, number]>;
};
type Affine = {
    a: number;
    b: number;
    c: number;
    d: number;
    centerX?: number;
    centerY?: number;
    outside?: 'wrap' | 'clear' | number;
    flipX?: boolean;
    flipY?: boolean;
    flipHeight?: number;
};
declare function rowColors(base: Uint32Array, lines: PaletteLines | undefined): RowColors | null;
declare function wrapAxes(w: boolean | 'x' | 'y' | undefined): {
    wrapX: boolean;
    wrapY: boolean;
};
declare const coord: (v: number, name: string) => number;
declare const alpha16: (v: number | undefined) => number;
declare function perRow(v: ArrayLike<number> | undefined, name: string, height: number): Int32Array | null;
type AffineFields = NonNullable<TilemapCommand['affine']>;
declare function checkAffine(o: TilemapOptions, height: number): {
    affine: AffineFields;
    rows: Int32Array | null;
};
declare function checkComposite(o: CompositeOptions, height: number): {
    math: {
        subtract: boolean;
        half: boolean;
        sub: boolean;
        fixed: Uint32Array;
        background: boolean;
    } | null;
    brightness: Uint8Array<ArrayBufferLike> | null;
    bits: 5 | 8;
    colorWindow: Win | null;
    clip: number;
    prevent: number;
};
declare function windowRows(w1: WindowSpan | ArrayLike<WindowSpan>, w2: WindowSpan | ArrayLike<WindowSpan>, height: number): Int32Array;
export { COORD_LIMIT, LAYER_LIMIT, LOGICS, checkWindow, windowMode, rowColors, wrapAxes, coord, alpha16, perRow, checkAffine, checkComposite, windowRows, };
export type { LayerOption, WindowSpan, WindowMode, CompositeOptions, ImageOptions, TextOptions, OutputOptions, ShapeOptions, TilemapOptions, Affine, AffineFields, };
