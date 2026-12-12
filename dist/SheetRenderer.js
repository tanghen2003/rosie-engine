import { loadDirectSheetBank, backgroundAtlasReader, rasterAtlasOam, rasterAtlasParts, } from './SpriteAtlas.js';
class SheetRenderer {
    constructor() {
        this.disposed = false;
    }
    async prepare(catalog, stage) {
        if (!catalog || this.disposed)
            return;
        const bank = await loadDirectSheetBank(catalog, stage);
        if (!this.disposed)
            this.bank = bank;
    }
    stats() {
        return this.bank?.stats() ?? null;
    }
    dispose() {
        this.disposed = true;
    }
    backgroundReader(chr) {
        return this.bank?.backgroundReader(chr) ?? backgroundAtlasReader(chr);
    }
    parts(parts, g, ox, oy, w, h, out) {
        rasterAtlasParts(parts, g, ox, oy, w, h, out);
    }
    objects(entries, g, bg, out, height) {
        rasterAtlasOam(entries, g, bg, out, this.bank, height);
    }
}
export { SheetRenderer };
