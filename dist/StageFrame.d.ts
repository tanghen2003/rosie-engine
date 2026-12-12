import { ImageFrame, Tileset, TileMap } from './Image2d.js';
declare const STAGE_MAX_WIDTH = 1280;
declare const STAGE_MAX_HEIGHT = 720;
type WindowUse = {
    w1?: 'inside' | 'outside';
    w2?: 'inside' | 'outside';
    logic?: 'or' | 'and' | 'xor' | 'xnor';
};
type Win = {
    w1: number;
    w2: number;
    logic: number;
};
declare function covers(w: Win, spans: Int32Array, b: number, x: number): boolean;
declare const emptySpans: Map<number, Int32Array<ArrayBufferLike>>;
declare function EMPTY_SPANS(h: number): Int32Array;
type CompositeState = {
    math: {
        subtract: boolean;
        half: boolean;
        sub: boolean;
        fixed: Uint32Array;
        background: boolean;
    } | null;
    brightness: Uint8Array | null;
    bits: 5 | 8;
    colorWindow: Win | null;
    clip: number;
    prevent: number;
};
declare class PaletteLines {
    readonly changes: readonly {
        line: number;
        index: number;
        color: number;
    }[];
    constructor(changes: readonly {
        line: number;
        index: number;
        color: number;
    }[]);
}
declare const paletteLines: (changes: readonly {
    line: number;
    index: number;
    color: number;
}[]) => PaletteLines;
type RowColors = {
    starts: Int32Array;
    colors: Uint32Array[];
};
type Clip = {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
};
type Common = {
    layer: number;
    seq: number;
    clip: Clip;
    screen: 0 | 1 | 2;
    math: boolean;
    mosaic: number;
    window: Win | null;
};
type ImageCommand = Common & {
    kind: 'image';
    frame: ImageFrame;
    x: number;
    y: number;
    flipX: boolean;
    flipY: boolean;
    alpha: number;
    tint: number | undefined;
    angle: number;
    scale: number;
    sprite: boolean;
    skip: Uint8Array | null;
    skipFrom: number;
    live: boolean;
    colors: Uint32Array | null;
    offset: number;
    limit: number;
    lut: Uint32Array | null;
    rows: RowColors | null;
};
type TilemapCommand = Common & {
    kind: 'tilemap';
    tileset: Tileset;
    map: TileMap;
    scrollX: number;
    scrollY: number;
    wrapX: boolean;
    wrapY: boolean;
    colors: Uint32Array | null;
    offset: number;
    paletteSize: number;
    paletteCount: number;
    limit: number;
    cells: 0 | 1 | 2;
    rows: RowColors | null;
    lineX: Int32Array | null;
    lineY: Int32Array | null;
    affine: {
        a: number;
        b: number;
        c: number;
        d: number;
        cx: number;
        cy: number;
        outside: number;
        flipX: boolean;
        flipY: boolean;
        flipHeight: number;
    } | null;
    affineRows: Int32Array | null;
};
type RectCommand = Common & {
    kind: 'rect';
    x: number;
    y: number;
    w: number;
    h: number;
    color: number;
    alpha: number;
};
type LineCommand = Common & {
    kind: 'line';
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    color: number;
    alpha: number;
};
type Command = ImageCommand | TilemapCommand | RectCommand | LineCommand;
type StageFrame = {
    width: number;
    height: number;
    background: number;
    commands: readonly Command[];
    palette: readonly number[] | 'bgr555' | null;
    backgroundLines: Uint32Array | null;
    software: boolean;
    composite: CompositeState | null;
    windows: Int32Array | null;
};
declare function tinted(t: number, tint: number): number;
declare const lutCache: WeakMap<Uint32Array<ArrayBufferLike>, Map<number, Uint32Array<ArrayBufferLike>>>;
declare function lutFor(colors: Uint32Array, offset: number, transparentZero: boolean, limit: number): Uint32Array;
declare function turnedBox(c: ImageCommand): [number, number, number, number];
declare const color: (v: number) => number;
declare function visibleCells(c: TilemapCommand, visit: (cell: number, cx: number, cy: number, x: number, y: number) => void): void;
export { visibleCells, STAGE_MAX_WIDTH, STAGE_MAX_HEIGHT, covers, emptySpans, EMPTY_SPANS, PaletteLines, paletteLines, tinted, lutCache, lutFor, turnedBox, color, };
export type { WindowUse, Win, CompositeState, RowColors, Clip, Common, ImageCommand, TilemapCommand, RectCommand, LineCommand, Command, StageFrame, };
