import { Framebuffer15 } from './Framebuffer15.js';
import { StrokeGlyph } from './VectorGlyphs.js';
type VectorFontOptions = {
    weight?: number;
    tracking?: number;
};
type VectorTextOptions = {
    color?: number;
    shadow?: number | null;
};
declare class VectorFont {
    private readonly glyphs;
    readonly size: number;
    readonly weight: number;
    readonly tracking: number;
    private readonly cache;
    constructor(size: number, o?: VectorFontOptions, glyphs?: Readonly<Record<string, StrokeGlyph>>);
    textWidth(text: string): number;
    draw(fb: Framebuffer15, text: string, x: number | 'center', y: number, o?: VectorTextOptions): void;
    private raster;
}
export { VectorFont, VectorFontOptions, VectorTextOptions };
