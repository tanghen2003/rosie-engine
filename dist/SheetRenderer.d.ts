import { DirectSheetBank, DirectSheetSpec } from './SpriteAtlas.js';
import { NesOamEntry } from './OamMemory.js';
import { GraphicPart, NesSpriteGraphics } from './GraphicsPrimitives.js';
type StagePixelReader = (tile: number, x: number, y: number) => number;
type SheetStats = ReturnType<DirectSheetBank['stats']>;
interface NesSheetRenderer {
    prepare(catalog: readonly DirectSheetSpec[] | undefined, stage: number): Promise<void>;
    stats(): SheetStats | null;
    dispose(): void;
    backgroundReader(chr: ArrayLike<number>): StagePixelReader | undefined;
    parts(parts: GraphicPart[], graphics: NesSpriteGraphics, ox: number, oy: number, w: number, h: number, out: Uint8ClampedArray): void;
    objects(entries: readonly NesOamEntry[], graphics: NesSpriteGraphics, bg: Uint8Array, out: Uint8ClampedArray, height?: number): void;
}
declare class SheetRenderer implements NesSheetRenderer {
    private bank;
    private disposed;
    prepare(catalog: readonly DirectSheetSpec[] | undefined, stage: number): Promise<void>;
    stats(): {
        loaded: number;
        failed: number;
        hits: number;
        misses: number;
        bgHits: number;
        usedRows: {
            [x: string]: number;
        };
    } | null;
    dispose(): void;
    backgroundReader(chr: ArrayLike<number>): StagePixelReader | undefined;
    parts(parts: GraphicPart[], g: NesSpriteGraphics, ox: number, oy: number, w: number, h: number, out: Uint8ClampedArray): void;
    objects(entries: readonly NesOamEntry[], g: NesSpriteGraphics, bg: Uint8Array, out: Uint8ClampedArray, height?: number): void;
}
export { NesSheetRenderer, SheetRenderer, SheetStats, StagePixelReader };
