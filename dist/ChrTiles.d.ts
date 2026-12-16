import { VirtualPpu } from './VirtualPpu.js';
type TileRows = readonly string[] | readonly (readonly number[])[];
declare const TILE_BYTES = 16;
declare function encodeTile(rows: TileRows): Uint8Array;
declare function tilePixel(bytes: ArrayLike<number>, offset: number, x: number, y: number): number;
declare function decodeTile(bytes: ArrayLike<number>, offset?: number): number[][];
declare function setTile(ppu: VirtualPpu, table: number, index: number, rows: TileRows): void;
declare function readTile(ppu: VirtualPpu, table: number, index: number): number[][];
export { TileRows, TILE_BYTES, encodeTile, decodeTile, tilePixel, setTile, readTile };
