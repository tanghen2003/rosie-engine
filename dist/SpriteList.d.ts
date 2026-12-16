import { NesOamEntry } from './OamMemory.js';
import { VirtualPpu } from './VirtualPpu.js';
type SpriteOptions = {
    palette?: number;
    flipX?: boolean;
    flipY?: boolean;
    behind?: boolean;
};
type SpriteLook = number | SpriteOptions;
type MetaspritePart = {
    dx: number;
    dy: number;
    tile: number;
    attr?: SpriteLook;
};
type MetaspriteOptions = SpriteOptions & {
    height?: 8 | 16;
};
declare const SPRITE_FLIP_X = 64;
declare const SPRITE_FLIP_Y = 128;
declare const SPRITE_BEHIND = 32;
declare function spriteAttr(look?: SpriteLook): number;
declare function spriteOptions(attr: number): Required<SpriteOptions>;
type SpriteListOptions = {
    visible?: {
        top: number;
        bottom: number;
    };
};
declare class SpriteList {
    private readonly list;
    private readonly top;
    private readonly bottom;
    dropped: number;
    constructor(options?: SpriteListOptions);
    get entries(): readonly NesOamEntry[];
    get length(): number;
    clear(): void;
    add(x: number, y: number, tile: number, look?: SpriteLook): boolean;
    addMeta(x: number, y: number, parts: readonly MetaspritePart[], options?: MetaspriteOptions): number;
    commit(ppu: VirtualPpu): void;
}
export { SpriteList, SpriteListOptions, SpriteOptions, SpriteLook, MetaspritePart, MetaspriteOptions, spriteAttr, spriteOptions, SPRITE_FLIP_X, SPRITE_FLIP_Y, SPRITE_BEHIND, };
