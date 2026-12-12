import { GraphicPart } from './GraphicsPrimitives.js';
import { NesOamEntry } from './OamMemory.js';
declare const OAM_CAPACITY = 64;
/** @deprecated Legacy, kept for existing games; use SPRITE_FLIP_X. */
declare const OAM_FLIP_X = 64;
/** @deprecated Legacy, kept for existing games; use SPRITE_FLIP_Y. */
declare const OAM_FLIP_Y = 128;
/** @deprecated Legacy, kept for existing games; use SPRITE_BEHIND. */
declare const OAM_BEHIND_BACKGROUND = 32;
/** @deprecated Legacy, kept for existing games; use SpriteList.addMeta parts. */
type OamObject = {
    slot: number;
    x: number;
    y: number;
    flip: boolean;
    parts: readonly GraphicPart[];
    behind?: boolean;
    visit?: () => readonly GraphicPart[];
};
type OamBuildOptions = {
    slots: number;
    reverse: boolean;
    capacity?: number;
};
/** @deprecated Legacy, kept for existing games; use SpriteList (add / addMeta, 64-sprite limit and dropped count). */
declare function buildOam(objects: readonly OamObject[], overlay: readonly NesOamEntry[], options: OamBuildOptions): NesOamEntry[];
export { OAM_CAPACITY, OAM_FLIP_X, OAM_FLIP_Y, OAM_BEHIND_BACKGROUND, OamObject, OamBuildOptions, buildOam, };
