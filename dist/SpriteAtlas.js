import { NesChrTileAtlas } from './ChrTileAtlas.js';
import { PPU_HEIGHT, PPU_MAX_HEIGHT, PPU_MAX_WIDTH } from './VirtualPpu.js';
import { LruCache } from '@rosie-engine/core';
class MetaspriteAtlas {
    constructor(tiles, limit = 128) {
        this.tiles = tiles;
        this.limit = limit;
        this.cells = new Map();
        this.hits = 0;
        this.misses = 0;
    }
    get size() {
        return this.cells.size;
    }
    frame(parts) {
        if (!parts.length)
            return;
        let x = 256, y = 256, right = 0, bottom = 0;
        for (const p of parts) {
            x = Math.min(x, p.x);
            y = Math.min(y, p.y + 1);
            right = Math.max(right, p.x + 8);
            bottom = Math.max(bottom, p.y + 9);
        }
        const w = right - x, h = bottom - y;
        if (w < 1 || h < 1 || w > 128 || h > 128)
            return;
        const key = parts
            .map((p) => [p.x - x, p.y + 1 - y, p.tile, p.attr, this.tiles.generation(p.tile)].join(','))
            .join(';');
        let cell = this.cells.get(key);
        if (cell) {
            this.hits++;
            this.cells.delete(key);
            this.cells.set(key, cell);
            return { x, y, ...cell };
        }
        this.misses++;
        const indices = new Uint8Array(w * h);
        for (let n = parts.length - 1; n >= 0; n--) {
            const p = parts[n];
            for (let yy = 0; yy < 8; yy++)
                for (let xx = 0; xx < 8; xx++) {
                    const v = this.tiles.pixel(p.tile, xx, yy, p.attr);
                    if (v)
                        indices[(p.y + 1 - y + yy) * w + p.x - x + xx] =
                            v | ((p.attr & 3) << 2) | (p.attr & 32);
                }
        }
        cell = { w, h, indices };
        this.cells.set(key, cell);
        if (this.cells.size > this.limit)
            this.cells.delete(this.cells.keys().next().value);
        return { x, y, ...cell };
    }
}
function directTileHex(chr, tile) {
    let result = '';
    for (let i = 0; i < 16; i++)
        result += (chr[tile * 16 + i] ?? 0).toString(16).padStart(2, '0');
    return result;
}
const guardBytes = new WeakMap();
function parsedGuards(sheet) {
    let parsed = guardBytes.get(sheet);
    if (!parsed) {
        parsed = Array.from({ length: 256 }, (_, t) => {
            const hex = sheet.guards[t];
            if (typeof hex !== 'string')
                return null;
            if (!/^[0-9a-f]{32}$/.test(hex))
                return hex;
            return Uint8Array.from({ length: 16 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
        });
        guardBytes.set(sheet, parsed);
    }
    return parsed;
}
function tileMatchesGuard(chr, tile, guard) {
    if (guard === null || guard === undefined)
        return false;
    if (typeof guard === 'string')
        return directTileHex(chr, tile) === guard;
    const off = tile * 16;
    // Values outside 0..255 never equal a parsed byte, as they never matched the hex form.
    for (let i = 0; i < 16; i++)
        if ((chr[off + i] ?? 0) !== guard[i])
            return false;
    return true;
}
function directPartsKey(parts, x, y) {
    return parts.map((p) => [p.x - x, p.y - y, p.tile, p.attr & 0xc3].join(',')).join(';');
}
class DirectSheetBank {
    constructor(createCanvas = () => document.createElement('canvas')) {
        this.createCanvas = createCanvas;
        this.cells = new Map();
        this.background = new Map();
        this.hits = 0;
        this.misses = 0;
        this.bgHits = 0;
        this.loaded = 0;
        this.failed = 0;
        this.usedRows = {};
    }
    add(sheet, image) {
        if (sheet.background) {
            const c = this.createCanvas();
            c.width = 128;
            c.height = 128;
            const ctx = c.getContext('2d');
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(image, 0, 0);
            const data = ctx.getImageData(0, 0, 128, 128).data;
            const pixels = new Uint8Array(128 * 128);
            for (let i = 0; i < pixels.length; i++)
                pixels[i] = data[i * 4];
            this.background.set(sheet.name, { sheet, pixels });
        }
        else
            for (const f of sheet.frames) {
                if (!f.parts.length || f.parts.some((p) => p.attr & 32))
                    continue;
                const [, , w, h] = f.rect;
                if (w > 128 || h > 128)
                    continue;
                const ox = Math.min(...f.parts.map((p) => p.dx)), oy = Math.min(...f.parts.map((p) => p.dy));
                const tiles = [...new Set(f.parts.map((p) => p.tile))];
                for (const flip of [false, true]) {
                    const parts = f.parts.map((p) => ({
                        x: flip ? w - (p.dx - ox) - 8 : p.dx - ox,
                        y: p.dy - oy,
                        tile: p.tile,
                        attr: p.attr ^ (flip ? 64 : 0),
                    }));
                    const key = directPartsKey(parts, 0, 0), list = this.cells.get(key) ?? [];
                    list.push({ sheet, rect: f.rect, flip, tiles, image });
                    this.cells.set(key, list);
                }
            }
        this.loaded++;
    }
    crop(cell) {
        if (cell.pixels)
            return cell.pixels;
        const [sx, sy, w, h] = cell.rect, c = this.createCanvas();
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(cell.image, sx, sy, w, h, 0, 0, w, h);
        const rgba = ctx.getImageData(0, 0, w, h).data, pixels = new Uint8Array(w * h);
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) {
                const p = (y * w + (cell.flip ? w - 1 - x : x)) * 4;
                pixels[y * w + x] = rgba[p + 3] ? rgba[p] : 0;
            }
        cell.pixels = pixels;
        return pixels;
    }
    frame(parts, chr) {
        if (!parts.length)
            return;
        const priority = parts[0].attr & 32;
        if (parts.some((p) => (p.attr & 32) !== priority)) {
            this.misses++;
            return;
        }
        const x = Math.min(...parts.map((p) => p.x)), y = Math.min(...parts.map((p) => p.y)) + 1, key = directPartsKey([...parts], x, y - 1);
        for (const cell of this.cells.get(key) ?? []) {
            const guards = parsedGuards(cell.sheet);
            if (!cell.tiles.every((t) => tileMatchesGuard(chr, t, guards[t])))
                continue;
            try {
                const pixels = this.crop(cell), [, , w, h] = cell.rect;
                this.hits++;
                return {
                    x,
                    y,
                    w,
                    h,
                    source: cell.sheet.name,
                    indices: priority ? pixels.map((v) => (v ? v | 32 : 0)) : pixels,
                };
            }
            catch {
                this.failed++;
                break;
            }
        }
        this.misses++;
        return;
    }
    backgroundReader(chr) {
        for (const { sheet, pixels } of this.background.values()) {
            if (chr.length !== 4096)
                continue;
            const guards = parsedGuards(sheet);
            let all = true;
            for (let t = 0; t < 256 && all; t++)
                all = tileMatchesGuard(chr, t, guards[t]);
            if (!all)
                continue;
            this.bgHits++;
            return (tile, x, y) => pixels[((tile >> 4) * 8 + y) * 128 + (tile & 15) * 8 + x];
        }
        return backgroundAtlasReader(chr);
    }
    stats() {
        return {
            loaded: this.loaded,
            failed: this.failed,
            hits: this.hits,
            misses: this.misses,
            bgHits: this.bgHits,
            usedRows: { ...this.usedRows },
        };
    }
}
// Cache image promises by URL across stage banks. Failed requests are evicted; banks retain
// independent mutable state. Bounded so images of stages left long ago can be released.
const DIRECT_IMAGE_CACHE_LIMIT = 64;
const directImageCache = new LruCache(DIRECT_IMAGE_CACHE_LIMIT);
function loadDirectSheetImage(uri, load = loadImage) {
    let pending = directImageCache.get(uri);
    if (!pending) {
        const request = load(uri).catch((error) => {
            if (directImageCache.get(uri) === request)
                directImageCache.delete(uri);
            throw error;
        });
        pending = request;
        directImageCache.set(uri, pending);
    }
    return pending;
}
function loadImage(uri) {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = uri;
    });
}
// For callers that change stage sets or run tests: release cached images or change the bound.
function clearDirectImageCache() {
    directImageCache.clear();
}
function setDirectImageCacheLimit(limit) {
    directImageCache.resize(limit);
}
async function loadDirectSheetBank(catalog, stage) {
    const bank = new DirectSheetBank();
    await Promise.all(catalog
        .filter((s) => s.stage === -1 || s.stage === stage)
        .map(async (s) => {
        try {
            const im = await loadDirectSheetImage(s.uri);
            bank.add(s, im);
        }
        catch {
            bank.failed++;
        }
    }));
    return bank;
}
// All sprite classes share the same OAM groups. A flattened group row is
// eligible only when ALL intersecting OAM entries are selected. Otherwise
// use tiles; invisible entries still consume scanline slots.
class SpriteRenderer {
    constructor() {
        this.atlas = new NesChrTileAtlas();
        this.frames = new MetaspriteAtlas(this.atlas);
        // Sized for the biggest picture; a frame is bg.length / height pixels wide.
        this.occupied = new Uint8Array(PPU_MAX_WIDTH);
        // Per-row buckets reused across frames to avoid per-frame allocation.
        this.rows = Array.from({ length: PPU_MAX_HEIGHT }, () => []);
        this.scratch = Array.from({ length: PPU_MAX_HEIGHT }, () => []);
        this.touched = [];
        this.frameRows = 0;
        this.fallbackRows = 0;
    }
    get decodedTiles() {
        return this.atlas.decodedTiles;
    }
    get frameHits() {
        return this.frames.hits;
    }
    get frameMisses() {
        return this.frames.misses;
    }
    get cachedFrames() {
        return this.frames.size;
    }
    render(entries, graphics, bg, out, direct, height = PPU_HEIGHT) {
        const width = bg.length / height;
        if (!Number.isInteger(height) || height < 1 || height > PPU_MAX_HEIGHT)
            throw new RangeError(`height ${height}`);
        if (!Number.isInteger(width) || width < 1 || width > PPU_MAX_WIDTH)
            throw new RangeError(`background is ${bg.length} pixels, not width x ${height}`);
        for (const e of entries)
            this.atlas.prepare(graphics.chr, e.tile);
        const groups = [];
        for (const e of entries) {
            const g = groups[groups.length - 1];
            if (g && g.parts[0].slot === e.slot)
                g.parts.push(e);
            else
                groups.push({ parts: [e] });
        }
        for (const g of groups)
            g.frame =
                direct?.frame(g.parts, graphics.chr) ??
                    (g.parts.length > 1 ? this.frames.frame(g.parts) : undefined);
        const rows = this.rows, scratch = this.scratch, touched = this.touched;
        for (let y = 0; y < height; y++)
            rows[y].length = 0;
        for (const group of groups) {
            touched.length = 0;
            for (const e of group.parts)
                for (let y = Math.max(0, e.y + 1); y < Math.min(height, e.y + 9); y++) {
                    const bucket = scratch[y];
                    if (!bucket.length)
                        touched.push(y);
                    bucket.push(e);
                }
            for (const y of touched) {
                const bucket = scratch[y];
                rows[y].push({ group, active: bucket.slice() });
                bucket.length = 0;
            }
        }
        const colors = Array.from({ length: 16 }, (_, i) => graphics.spriteRGB(i >> 2, i & 3));
        const occupied = this.occupied;
        out.fill(0);
        let y = 0;
        const put = (x, v) => {
            if (x < 0 || x >= width || !v || occupied[x])
                return;
            occupied[x] = 1;
            const p = y * width + x;
            if (v & 32 && bg[p])
                return;
            const c = colors[v & 15], off = p * 4;
            out[off] = c[0];
            out[off + 1] = c[1];
            out[off + 2] = c[2];
            out[off + 3] = 255;
        };
        for (y = 0; y < height; y++) {
            const row = rows[y];
            if (!row.length)
                continue;
            occupied.fill(0, 0, width);
            let count = 0;
            for (const { group: g, active } of row) {
                const available = 8 - count, selected = Math.min(available, active.length);
                count += selected;
                const f = g.frame;
                if (f && selected === active.length) {
                    this.frameRows++;
                    if (f.source && direct)
                        direct.usedRows[f.source] = (direct.usedRows[f.source] ?? 0) + 1;
                    const off = (y - f.y) * f.w;
                    for (let x = 0; x < f.w; x++)
                        put(f.x + x, f.indices[off + x]);
                }
                else {
                    this.fallbackRows++;
                    for (let j = 0; j < selected; j++) {
                        const e = active[j];
                        for (let x = 0; x < 8; x++) {
                            const v = this.atlas.pixel(e.tile, x, y - e.y - 1, e.attr);
                            if (v)
                                put(e.x + x, v | ((e.attr & 3) << 2) | (e.attr & 32));
                        }
                    }
                }
                if (count === 8)
                    break;
            }
        }
    }
    partsRGBA(parts, g, ox, oy, w, h, out) {
        out.fill(0);
        for (const p of parts)
            this.atlas.prepare(g.chr, p.tile);
        for (let j = parts.length - 1; j >= 0; j--) {
            const p = parts[j];
            for (let y = 0; y < 8; y++)
                for (let x = 0; x < 8; x++) {
                    const v = this.atlas.pixel(p.tile, x, y, p.attr), dx = p.dx - ox + x, dy = p.dy - oy + y;
                    if (!v || dx < 0 || dx >= w || dy < 0 || dy >= h)
                        continue;
                    const c = g.spriteRGB(p.attr, v), off = (dy * w + dx) * 4;
                    out[off] = c[0];
                    out[off + 1] = c[1];
                    out[off + 2] = c[2];
                    out[off + 3] = 255;
                }
        }
    }
}
const atlasRenderers = new WeakMap();
function getSpriteRenderer(graphics) {
    let renderer = atlasRenderers.get(graphics);
    if (!renderer) {
        renderer = new SpriteRenderer();
        atlasRenderers.set(graphics, renderer);
    }
    return renderer;
}
function rasterAtlasOam(entries, graphics, bg, out, direct, height = PPU_HEIGHT) {
    getSpriteRenderer(graphics).render(entries, graphics, bg, out, direct, height);
}
function rasterAtlasParts(parts, graphics, ox, oy, w, h, out) {
    getSpriteRenderer(graphics).partsRGBA(parts, graphics, ox, oy, w, h, out);
}
const bgAtlases = new WeakMap();
function backgroundAtlasReader(chr) {
    let atlas = bgAtlases.get(chr);
    if (!atlas) {
        atlas = new NesChrTileAtlas();
        bgAtlases.set(chr, atlas);
    }
    for (let tile = 0; tile < 256; tile++)
        atlas.prepare(chr, tile);
    return (tile, x, y) => atlas.pixel(tile, x, y, 0);
}
function drawPlayerAtlasFrame(ctx, image, frame, x, y, flip = false) {
    if (frame.blank)
        return;
    const [sx, sy, w, h] = frame.rect, [ox, oy] = (flip ? frame.flippedOrigin : frame.origin);
    ctx.save();
    try {
        ctx.imageSmoothingEnabled = false;
        ctx.translate(x + ox + (flip ? w : 0), y + oy);
        if (flip)
            ctx.scale(-1, 1);
        ctx.drawImage(image, sx, sy, w, h, 0, 0, w, h);
    }
    finally {
        ctx.restore();
    }
}
export { directTileHex, loadDirectSheetImage, clearDirectImageCache, setDirectImageCacheLimit, DirectSheetBank, loadDirectSheetBank, MetaspriteAtlas, SpriteRenderer, rasterAtlasOam, rasterAtlasParts, backgroundAtlasReader, drawPlayerAtlasFrame, };
