import { NTWrite } from './NametableMemory.js';
declare const NT_COLUMNS = 32;
declare const NT_ROWS = 30;
declare const NT_ATTRIBUTE_OFFSET = 960;
declare const NT_PAGE_SIZE = 1024;
declare const NT_FIRST_ADDRESS = 8192;
/** @deprecated Legacy, kept for existing games; use TileLayer (tile coordinates on the 64x60 plane). */
declare function nametableBase(page: number): number;
/** @deprecated Legacy, kept for existing games; use TileLayer.set / TileLayer.addressOf. */
declare function tileAddress(base: number, tx: number, ty: number): number;
/** @deprecated Legacy, kept for existing games; use TileLayer.setPalette. */
declare function attributeAddress(base: number, tx: number, ty: number): number;
/** @deprecated Legacy, kept for existing games; use TileLayer.paletteAt. */
declare function attributeShift(tx: number, ty: number): number;
/** @deprecated Legacy, kept for existing games; use TileLayer.paletteAt. */
declare function attributePalette(attr: number, tx: number, ty: number): number;
/** @deprecated Legacy, kept for existing games; use TileLayer.setPalette. */
declare function mergeAttribute(old: number, tx: number, ty: number, palette: number): number;
/** @deprecated Legacy, kept for existing games; use TileLayer.drawBlock. */
declare function metatileWrites(base: number, metaCol: number, metaRow: number, tiles: ArrayLike<number>, attr: number): NTWrite[];
type ScreenView = {
    screen: number;
    x: number;
    y: number;
};
declare function horizontalViews(cam: number, screenSize: number, hasScreen: (screen: number) => boolean): ScreenView[];
type StreamOptions = {
    unit: number;
    ahead: number;
    behind: number;
    maxStep: number;
};
declare function streamIndices(oldPos: number, newPos: number, options: StreamOptions): number[];
export { NT_COLUMNS, NT_ROWS, NT_ATTRIBUTE_OFFSET, NT_PAGE_SIZE, NT_FIRST_ADDRESS, ScreenView, StreamOptions, nametableBase, tileAddress, attributeAddress, attributeShift, attributePalette, mergeAttribute, metatileWrites, horizontalViews, streamIndices, };
