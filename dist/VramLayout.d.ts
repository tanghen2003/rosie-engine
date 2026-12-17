import { PolyTexture } from './PolyTypes.js';
declare const VRAM_WIDTH = 1024, VRAM_HEIGHT = 512;
type VramPlace = {
    x: number;
    y: number;
    clutX: number;
    clutY: number;
};
type VramArea = {
    kind: 'picture' | 'texture' | 'clut';
    x: number;
    y: number;
    w: number;
    h: number;
    source?: PolyTexture | Uint16Array;
};
type VramReport = {
    pictures: number;
    textures: number;
    cluts: number;
    free: number;
    pages: [number, number][];
};
declare const unitsFor: (texels: number, depth: number) => number;
declare class VramLayout {
    readonly areas: VramArea[];
    private readonly cells;
    private readonly texelPlaces;
    private readonly clutPlaces;
    framebuffers(w: number, h: number, o?: {
        double?: boolean;
    }): [number, number][];
    place(tex: PolyTexture): PolyTexture;
    private keep;
    report(): VramReport;
    picture(): Uint8ClampedArray;
    private reserve;
    private blocked;
    private findTexels;
    private findClut;
}
declare function packVram(textures: readonly PolyTexture[], o?: {
    width?: number;
    height?: number;
    double?: boolean;
}): {
    layout: VramLayout;
    textures: PolyTexture[];
};
export { VramLayout, VramPlace, VramArea, VramReport, packVram, VRAM_WIDTH, VRAM_HEIGHT, unitsFor };
