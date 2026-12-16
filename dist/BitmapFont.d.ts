import { Image2d, ImageFrame } from './Image2d.js';
type BitmapFontOptions = {
    width: number;
    height: number;
    chars: string;
    advance?: number;
    lineHeight?: number;
};
declare class BitmapFont {
    readonly image: Image2d;
    readonly width: number;
    readonly height: number;
    readonly advance: number;
    readonly lineHeight: number;
    private readonly glyphs;
    constructor(image: Image2d, o: BitmapFontOptions);
    glyph(char: string): ImageFrame | undefined;
    measure(text: string): {
        width: number;
        height: number;
    };
}
export { BitmapFont, BitmapFontOptions };
