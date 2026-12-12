import { GraphicPart, NesSpriteGraphics } from './GraphicsPrimitives.js';
import { NesOamEntry } from './OamMemory.js';
import { NesChrTileAtlas } from './ChrTileAtlas.js';
type IndexedFrame = {
    x: number;
    y: number;
    w: number;
    h: number;
    indices: Uint8Array;
    source?: string;
};
declare class MetaspriteAtlas {
    private readonly tiles;
    private readonly limit;
    private readonly cells;
    hits: number;
    misses: number;
    constructor(tiles: NesChrTileAtlas, limit?: number);
    get size(): number;
    frame(parts: readonly NesOamEntry[]): IndexedFrame | undefined;
}
type DirectSheetSpec = {
    name: string;
    stage: number;
    size: number[];
    uri: string;
    guards: Record<string, string>;
    background?: boolean;
    frames: {
        rect: number[];
        parts: GraphicPart[];
    }[];
};
declare function directTileHex(chr: ArrayLike<number>, tile: number): string;
declare class DirectSheetBank {
    private readonly createCanvas;
    private readonly cells;
    private readonly background;
    hits: number;
    misses: number;
    bgHits: number;
    loaded: number;
    failed: number;
    readonly usedRows: Record<string, number>;
    constructor(createCanvas?: () => HTMLCanvasElement);
    add(sheet: DirectSheetSpec, image: CanvasImageSource): void;
    private crop;
    frame(parts: readonly NesOamEntry[], chr: ArrayLike<number>): IndexedFrame | undefined;
    backgroundReader(chr: ArrayLike<number>): (tile: number, x: number, y: number) => number;
    stats(): {
        loaded: number;
        failed: number;
        hits: number;
        misses: number;
        bgHits: number;
        usedRows: {
            [x: string]: number;
        };
    };
}
declare function loadDirectSheetImage(uri: string, load?: (uri: string) => Promise<HTMLImageElement>): Promise<HTMLImageElement>;
declare function clearDirectImageCache(): void;
declare function setDirectImageCacheLimit(limit: number): void;
declare function loadDirectSheetBank(catalog: readonly DirectSheetSpec[], stage: number): Promise<DirectSheetBank>;
declare class SpriteRenderer {
    private readonly atlas;
    private readonly frames;
    private readonly occupied;
    private readonly rows;
    private readonly scratch;
    private readonly touched;
    frameRows: number;
    fallbackRows: number;
    get decodedTiles(): number;
    get frameHits(): number;
    get frameMisses(): number;
    get cachedFrames(): number;
    render(entries: readonly NesOamEntry[], graphics: NesSpriteGraphics, bg: Uint8Array, out: Uint8ClampedArray, direct?: DirectSheetBank, height?: number): void;
    partsRGBA(parts: GraphicPart[], g: NesSpriteGraphics, ox: number, oy: number, w: number, h: number, out: Uint8ClampedArray): void;
}
declare function rasterAtlasOam(entries: readonly NesOamEntry[], graphics: NesSpriteGraphics, bg: Uint8Array, out: Uint8ClampedArray, direct?: DirectSheetBank, height?: number): void;
declare function rasterAtlasParts(parts: GraphicPart[], graphics: NesSpriteGraphics, ox: number, oy: number, w: number, h: number, out: Uint8ClampedArray): void;
declare function backgroundAtlasReader(chr: ArrayLike<number>): (tile: number, x: number, y: number) => number;
type PlayerAtlasFrame = {
    rect: readonly number[];
    origin: readonly number[];
    flippedOrigin: readonly number[];
    blank: boolean;
};
declare function drawPlayerAtlasFrame(ctx: CanvasRenderingContext2D, image: CanvasImageSource, frame: PlayerAtlasFrame, x: number, y: number, flip?: boolean): void;
export { directTileHex, loadDirectSheetImage, clearDirectImageCache, setDirectImageCacheLimit, DirectSheetSpec, DirectSheetBank, loadDirectSheetBank, MetaspriteAtlas, SpriteRenderer, rasterAtlasOam, rasterAtlasParts, backgroundAtlasReader, PlayerAtlasFrame, drawPlayerAtlasFrame, };
