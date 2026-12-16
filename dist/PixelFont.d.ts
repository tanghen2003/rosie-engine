import { Framebuffer15 } from './Framebuffer15.js';
import type { PolyTexture } from './PolyTypes.js';
declare const FONT_3X5: Readonly<Record<string, string>>;
type TextOptions = {
    scale?: number;
    color?: number;
    shadow?: number | null;
};
declare class PixelFont {
    readonly width: number;
    readonly height: number;
    private readonly masks;
    private readonly blank;
    private sheetTexture;
    constructor(glyphs?: Readonly<Record<string, string>>);
    get sheet(): PolyTexture;
    textWidth(text: string, scale?: number): number;
    draw(fb: Framebuffer15, text: string, x: number | 'center', y: number, o?: TextOptions): void;
}
export { PixelFont, FONT_3X5, TextOptions };
