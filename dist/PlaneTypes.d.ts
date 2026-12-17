type PlaneCells = {
    colors: 16 | 256 | 2048;
    pixels: Uint8Array | Uint16Array;
};
type PlaneMap = {
    width: number;
    height: number;
    size: 8 | 16;
    chars: Uint32Array;
};
type PerRow = ArrayLike<number>;
type PlaneWindowUse = {
    w0?: 'inside' | 'outside';
    w1?: 'inside' | 'outside';
    logic?: 'or' | 'and';
};
type PlaneLayer = {
    priority: number;
    mix?: number;
    lineColor?: boolean;
    offset?: 'a' | 'b';
    window?: PlaneWindowUse;
    mixWindow?: PlaneWindowUse;
};
declare const CHAR_MAX = 32767, CHAR_FLIP_X = 1073741824, CHAR_FLIP_Y = 2147483648;
declare function planeChar(cell: number, o?: {
    palette?: number;
    flipX?: boolean;
    flipY?: boolean;
}): number;
declare function whole(v: number, name: string, lo: number, hi: number): number;
declare function checkMap(map: PlaneMap, cells: PlaneCells, side: number): void;
declare function checkLayer(o: PlaneLayer): void;
declare function checkPerRow(v: PerRow | undefined, name: string, count: number): void;
export { planeChar, whole, checkMap, checkLayer, checkPerRow, PlaneCells, PlaneMap, PlaneLayer, PlaneWindowUse, PerRow, CHAR_MAX, CHAR_FLIP_X, CHAR_FLIP_Y, };
