import { Framebuffer15 } from './Framebuffer15.js';
import { PolyTexture, SemiMode } from './PolyTypes.js';
declare const TILE2D_FLIP_X = 16384, TILE2D_FLIP_Y = 32768, TILE2D_INDEX = 16383;
type TileLayer2dOptions = {
    wrap?: boolean;
    semi?: SemiMode;
};
declare class TileLayer2d {
    readonly atlas: PolyTexture;
    readonly tileSize: number;
    readonly columns: number;
    readonly rows: number;
    readonly cells: Uint16Array;
    wrap: boolean;
    semi: SemiMode | undefined;
    private readonly perRow;
    constructor(atlas: PolyTexture, tileSize: number, columns: number, rows: number, o?: TileLayer2dOptions);
    get tileCount(): number;
    set(column: number, row: number, cell: number): void;
    get(column: number, row: number): number;
    draw(fb: Framebuffer15, scrollX: number, scrollY: number): number;
    private drawCell;
}
export { TileLayer2d, TileLayer2dOptions, TILE2D_FLIP_X, TILE2D_FLIP_Y, TILE2D_INDEX };
