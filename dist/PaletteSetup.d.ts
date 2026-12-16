import { VirtualPpu } from './VirtualPpu.js';
type PaletteColors = readonly [number, number, number];
type PaletteSet = {
    backdrop: number;
    background?: readonly (PaletteColors | null)[];
    sprites?: readonly (PaletteColors | null)[];
};
declare function paletteIndex(kind: 'background' | 'sprite', group: number, color: number): number;
declare function writePaletteEntries(ppu: VirtualPpu, index: number, colors: readonly number[]): void;
declare function setBackdrop(ppu: VirtualPpu, color: number): void;
declare function setBackgroundPalette(ppu: VirtualPpu, group: number, colors: PaletteColors): void;
declare function setSpritePalette(ppu: VirtualPpu, group: number, colors: PaletteColors): void;
declare function setPalettes(ppu: VirtualPpu, set: PaletteSet): void;
export { PaletteColors, PaletteSet, paletteIndex, writePaletteEntries, setBackdrop, setBackgroundPalette, setSpritePalette, setPalettes, };
