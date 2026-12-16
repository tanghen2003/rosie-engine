import { ImageFrame, Palette, Tileset } from '@rosie-engine/render2d';
import { TileRows } from './ChrTiles.js';
import { PaletteSet } from './PaletteSetup.js';
declare function nesTileset(tiles: readonly TileRows[] | Readonly<Record<number, TileRows>>, palette?: Palette): Tileset;
declare function chrTileset(chr: ArrayLike<number>, palette?: Palette): Tileset;
declare function tileFrame(set: Tileset, n: number): ImageFrame;
declare function nesPalette(source: PaletteSet | ArrayLike<number>, colors?: readonly (number | readonly number[])[]): Palette;
export { nesTileset, chrTileset, tileFrame, nesPalette };
