import {
  DirectSheetBank,
  DirectSheetSpec,
  loadDirectSheetBank,
  backgroundAtlasReader,
  rasterAtlasOam,
  rasterAtlasParts,
} from './SpriteAtlas.js';
import { NesOamEntry } from './OamMemory.js';
import { GraphicPart, NesSpriteGraphics } from './GraphicsPrimitives.js';

type StagePixelReader = (tile: number, x: number, y: number) => number;
type SheetStats = ReturnType<DirectSheetBank['stats']>;
// A renderer instance belongs to one session. PNG sheets are the preferred source;
// live CHR is decoded into the same atlas for recipes that cannot match safely.
interface NesSheetRenderer {
  prepare(catalog: readonly DirectSheetSpec[] | undefined, stage: number): Promise<void>;
  stats(): SheetStats | null;
  dispose(): void;
  backgroundReader(chr: ArrayLike<number>): StagePixelReader | undefined;
  parts(
    parts: GraphicPart[],
    graphics: NesSpriteGraphics,
    ox: number,
    oy: number,
    w: number,
    h: number,
    out: Uint8ClampedArray,
  ): void;
  // `bg` and `out` cover the picture: width x height (height 240 unless given).
  objects(
    entries: readonly NesOamEntry[],
    graphics: NesSpriteGraphics,
    bg: Uint8Array,
    out: Uint8ClampedArray,
    height?: number,
  ): void;
}
class SheetRenderer implements NesSheetRenderer {
  private bank: DirectSheetBank | undefined;
  private disposed = false;
  async prepare(catalog: readonly DirectSheetSpec[] | undefined, stage: number) {
    if (!catalog || this.disposed) return;
    const bank = await loadDirectSheetBank(catalog, stage);
    if (!this.disposed) this.bank = bank;
  }
  stats() {
    return this.bank?.stats() ?? null;
  }
  dispose() {
    this.disposed = true;
  }
  backgroundReader(chr: ArrayLike<number>): StagePixelReader | undefined {
    return this.bank?.backgroundReader(chr) ?? backgroundAtlasReader(chr);
  }
  parts(
    parts: GraphicPart[],
    g: NesSpriteGraphics,
    ox: number,
    oy: number,
    w: number,
    h: number,
    out: Uint8ClampedArray,
  ) {
    rasterAtlasParts(parts, g, ox, oy, w, h, out);
  }
  objects(
    entries: readonly NesOamEntry[],
    g: NesSpriteGraphics,
    bg: Uint8Array,
    out: Uint8ClampedArray,
    height?: number,
  ) {
    rasterAtlasOam(entries, g, bg, out, this.bank, height);
  }
}
export { NesSheetRenderer, SheetRenderer, SheetStats, StagePixelReader };
