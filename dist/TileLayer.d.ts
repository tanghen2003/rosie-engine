import { VirtualPpu } from './VirtualPpu.js';
declare const TILE_COLUMNS = 64;
declare const TILE_ROWS = 60;
declare class TileLayer {
    readonly ppu: VirtualPpu;
    readonly columns: number;
    readonly rows = 60;
    constructor(ppu: VirtualPpu);
    private cell;
    addressOf(x: number, y: number): number;
    get(x: number, y: number): number;
    set(x: number, y: number, tile: number): void;
    setRow(x: number, y: number, tiles: ArrayLike<number>): void;
    setColumn(x: number, y: number, tiles: ArrayLike<number>): void;
    fill(x: number, y: number, width: number, height: number, tile: number): void;
    drawMap(x: number, y: number, rows: ReadonlyArray<ArrayLike<number>>): void;
    drawBlock(x: number, y: number, tiles: ReadonlyArray<ArrayLike<number>>, palette?: number | ReadonlyArray<ReadonlyArray<number>>): void;
    paletteAt(x: number, y: number): number;
    setPalette(x: number, y: number, palette: number): void;
    fillPalette(x: number, y: number, width: number, height: number, palette: number): void;
    private writeQuadrant;
}
export { TileLayer, TILE_COLUMNS, TILE_ROWS };
