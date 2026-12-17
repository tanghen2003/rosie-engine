declare const IMAGE_MAX_SIZE = 4096;
declare function checkInt(v: number, name: string, min: number, max: number): number;
declare function rgba(r: number, g: number, b: number, a?: number): number;
type ImageFrame = {
    readonly image: Image2d | IndexedImage;
    readonly sx: number;
    readonly sy: number;
    readonly w: number;
    readonly h: number;
};
declare class Image2d {
    readonly width: number;
    readonly height: number;
    readonly pixels: Uint32Array;
    constructor(width: number, height: number, pixels?: Uint32Array);
    static fromRgba(width: number, height: number, bytes: ArrayLike<number>): Image2d;
    get(x: number, y: number): number;
    set(x: number, y: number, color: number): void;
    frame(sx?: number, sy?: number, w?: number, h?: number): ImageFrame;
    frames(w: number, h: number, count?: number): ImageFrame[];
}
declare const PALETTE_SIZE = 256;
declare class Palette {
    readonly length: number;
    private colors;
    private held;
    constructor(colors: ArrayLike<number>);
    get(i: number): number;
    set(i: number, color: number): void;
    setAll(colors: ArrayLike<number>, start?: number): void;
    cycle(start: number, count: number, by?: number): void;
    snapshot(): Uint32Array;
    private own;
}
declare class IndexedImage {
    readonly width: number;
    readonly height: number;
    readonly indices: Uint8Array;
    readonly transparentZero: boolean;
    palette: Palette | undefined;
    private readonly largest;
    constructor(width: number, height: number, indices?: Uint8Array, options?: {
        transparentZero?: boolean;
        palette?: Palette;
    });
    static fromImage(image: Image2d, palette: Palette): IndexedImage;
    get(x: number, y: number): number;
    set(x: number, y: number, index: number): void;
    frame(sx?: number, sy?: number, w?: number, h?: number): ImageFrame;
    frames(w: number, h: number, count?: number): ImageFrame[];
    maxIndex(sx: number, sy: number, w: number, h: number): number;
}
type Tileset = {
    readonly image: Image2d | IndexedImage;
    readonly size: number;
    readonly columns: number;
    readonly count: number;
    readonly opaque: boolean;
};
declare function tileset(image: Image2d | IndexedImage, size: number): Tileset;
type TileMap = {
    readonly width: number;
    readonly height: number;
    readonly tiles: Uint16Array;
    readonly attrs: Uint8Array;
};
declare const TILE_PALETTE = 15;
declare const TILE_FLIP_X = 16;
declare const TILE_FLIP_Y = 32;
declare const TILE_FRONT = 64;
declare function tileAttr(o: {
    palette?: number;
    flipX?: boolean;
    flipY?: boolean;
    front?: boolean;
}): number;
declare function tileMap(width: number, height: number, tiles?: ArrayLike<number>, attrs?: ArrayLike<number>): TileMap;
declare function tileAt(map: TileMap, tx: number, ty: number, wrap?: boolean): number;
declare function setTile(map: TileMap, tx: number, ty: number, tile: number, attrs?: number): void;
export { rgba, Image2d, IndexedImage, Palette, PALETTE_SIZE, ImageFrame, tileAttr, TILE_PALETTE, TILE_FLIP_X, TILE_FLIP_Y, TILE_FRONT, Tileset, tileset, TileMap, tileMap, tileAt, setTile, checkInt, IMAGE_MAX_SIZE, };
