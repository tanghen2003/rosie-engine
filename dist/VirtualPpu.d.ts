import { NesOamEntry } from './OamMemory.js';
type NesMirroring = 'horizontal' | 'vertical' | 'single0' | 'single1' | 'four';
type PpuControl = {
    backgroundTable: number;
    spriteTable: number;
    spriteHeight: 8 | 16;
};
type PpuMask = {
    showBackground: boolean;
    showSprites: boolean;
    backgroundLeft: boolean;
    spritesLeft: boolean;
};
type PpuWrite = {
    address: number;
    bytes: ArrayLike<number>;
};
type ScrollSplit = {
    line: number;
    x: number;
    y: number;
};
type PpuSnapshot = {
    chr: number[];
    vram: number[];
    palette: number[];
    oam: number[];
    mirroring: NesMirroring;
    control: PpuControl;
    mask: PpuMask;
    scrollX: number;
    scrollY: number;
    scrollSplits?: ScrollSplit[];
    width?: number;
    oamXHigh?: number[];
    height?: number;
    oamYHigh?: number[];
};
type VirtualPpuOptions = {
    width?: number;
    height?: number;
};
declare const PPU_WIDTH = 256;
declare const PPU_HEIGHT = 240;
declare const PPU_MIN_WIDTH = 256;
declare const PPU_MAX_WIDTH = 640;
declare const PPU_MIN_HEIGHT = 240;
declare const PPU_MAX_HEIGHT = 360;
declare const SCROLL_PLANE_WIDTH = 512;
declare const SCROLL_PLANE_HEIGHT = 480;
declare const WIDE_PLANE_FROM = 433;
declare class VirtualPpu {
    readonly chr: Uint8Array<ArrayBuffer>;
    readonly vram: Uint8Array;
    readonly palette: Uint8Array<ArrayBuffer>;
    readonly oam: Uint8Array<ArrayBuffer>;
    readonly oamXHigh: Uint8Array<ArrayBuffer>;
    readonly oamYHigh: Uint8Array<ArrayBuffer>;
    readonly width: number;
    readonly height: number;
    readonly planeWidth: number;
    readonly planeHeight = 480;
    mirroring: NesMirroring;
    readonly control: PpuControl;
    readonly mask: PpuMask;
    scrollX: number;
    scrollY: number;
    private splits;
    readonly revisions: {
        chr: number;
        vram: number;
        palette: number;
        oam: number;
    };
    constructor(mirroring?: NesMirroring, options?: VirtualPpuOptions);
    get wide(): boolean;
    get tall(): boolean;
    get tables(): number;
    spriteX(index: number): number;
    spriteY(index: number): number;
    tableAt(column: number, row: number): number;
    tableOffset(table: number): number;
    nametableOffset(address: number): number;
    readTable(table: number, offset: number): number;
    writeTable(table: number, offset: number, bytes: ArrayLike<number> | number, increment?: 1 | 32): void;
    read(address: number): number;
    write(address: number, bytes: ArrayLike<number> | number, increment?: 1 | 32): void;
    applyWrites(writes: readonly PpuWrite[]): void;
    setOamBytes(bytes: ArrayLike<number>): void;
    setOamEntries(entries: readonly NesOamEntry[]): void;
    setScroll(x: number, y: number): void;
    get scrollSplits(): readonly ScrollSplit[];
    setScrollSplits(splits: readonly ScrollSplit[]): void;
    scrollAt(line: number): {
        x: number;
        y: number;
    };
    snapshot(): PpuSnapshot;
    restore(s: PpuSnapshot): void;
}
export { NesMirroring, PpuControl, PpuMask, PpuWrite, ScrollSplit, PpuSnapshot, VirtualPpuOptions, PPU_WIDTH, PPU_HEIGHT, PPU_MIN_WIDTH, PPU_MAX_WIDTH, PPU_MIN_HEIGHT, PPU_MAX_HEIGHT, WIDE_PLANE_FROM, SCROLL_PLANE_WIDTH, SCROLL_PLANE_HEIGHT, VirtualPpu, };
