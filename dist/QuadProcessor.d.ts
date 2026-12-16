import { SpriteBuffer } from './SpriteBuffer.js';
import { LineOptions, QuadCorners, QuadOptions, QuadPoint, QuadTexture } from './QuadTypes.js';
import { ArrayBook } from './ArrayBook.js';
import { QuadVram, VramSnapshot } from './QuadVram.js';
type ClipUse = {
    clip?: 'inside' | 'outside';
};
type CommandOptions = QuadOptions & ClipUse;
type LineCommandOptions = LineOptions & ClipUse;
type SpriteFlips = {
    flipX?: boolean;
    flipY?: boolean;
};
type QuadNote = {
    count: number;
    x: number;
    y: number;
};
type QuadWork = {
    pixels: number;
    mixed: number;
    far: QuadNote;
    codes: QuadNote;
};
type ProcessorSnapshot = {
    picture: string | null;
    vram: VramSnapshot;
};
declare const CORNER_MIN = -1024, CORNER_MAX = 1023;
declare class QuadProcessor {
    readonly width: number;
    readonly height: number;
    readonly maxCommands: number;
    readonly vram: QuadVram;
    commands: number;
    work: QuadWork;
    private drawing;
    private showing;
    private begun;
    private originX;
    private originY;
    private inside;
    private readonly flat;
    constructor(width?: number, height?: number, maxCommands?: number, book?: ArrayBook);
    get shown(): SpriteBuffer;
    get origin(): QuadPoint;
    get clip(): {
        x: number;
        y: number;
        w: number;
        h: number;
    };
    begin(erase?: number): void;
    end(): void;
    snapshot(picture?: boolean): ProcessorSnapshot;
    restore(s: ProcessorSnapshot): void;
    setOrigin(x: number, y: number): void;
    setClip(x: number, y: number, w: number, h: number): void;
    sprite(tex: QuadTexture, x: number, y: number, o?: CommandOptions & SpriteFlips): void;
    scaled(tex: QuadTexture, a: QuadPoint, c: QuadPoint, o?: CommandOptions & SpriteFlips): void;
    quad(tex: QuadTexture, corners: QuadCorners, o?: CommandOptions): void;
    polygon(color: number, corners: QuadCorners, o?: CommandOptions): void;
    line(color: number, a: QuadPoint, b: QuadPoint, o?: LineCommandOptions): void;
    outline(color: number, corners: QuadCorners, o?: CommandOptions): void;
    private draw;
    private move;
    private moved;
}
export { ProcessorSnapshot, QuadWork, QuadNote, CORNER_MIN, CORNER_MAX, QuadProcessor, CommandOptions, LineCommandOptions, SpriteFlips, ClipUse, };
