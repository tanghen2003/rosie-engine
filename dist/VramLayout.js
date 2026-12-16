const VRAM_WIDTH = 1024, VRAM_HEIGHT = 512, 
// The layout's grain: 4 units across, one row down.
CELL = 4, COLS = VRAM_WIDTH / CELL, PAGE_UNITS = 64, PAGE_TEXELS = 256;
const depthOf = (t) => t.depth ?? 4;
// Bits a texel takes: a direct-color texel is a whole 16-bit unit.
const bitsOf = (depth) => (depth === 15 ? 16 : depth);
// Units across for `texels` texels of a depth.
const unitsFor = (texels, depth) => Math.ceil((texels * bitsOf(depth)) / 16);
const pow2 = (n) => n >= 1 && (n & (n - 1)) === 0;
class VramLayout {
    constructor() {
        this.areas = [];
        // Owner of each cell (CELL units by one row): 0 free, else 1 + an index into areas.
        this.cells = new Uint16Array(COLS * VRAM_HEIGHT);
        // Places by texel array and color table, so windows and repeats share them.
        this.texelPlaces = new Map();
        this.clutPlaces = new Map();
    }
    // Reserves the picture (two of them, one under or beside the other, when `double`) at
    // the top left. Returns their corners.
    framebuffers(w, h, o = {}) {
        if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1)
            throw new RangeError(`picture ${w}x${h}`);
        const at = [[0, 0]];
        if (o.double)
            at.push(2 * h <= VRAM_HEIGHT ? [0, h] : [w, 0]);
        for (const [x, y] of at)
            if (!this.reserve('picture', x, y, w, h))
                throw new RangeError(`VRAM: ${o.double ? 'two' : 'a'} ${w}x${h} picture${o.double ? 's' : ''} do not fit`);
        return at;
    }
    // The texture with its place in VRAM (`vram`), placing its texels and color table the
    // first time they are seen. Throws a RangeError when there is no room left.
    place(tex) {
        const depth = depthOf(tex), rowTexels = 1 << tex.shift, rows = Math.ceil(tex.texels.length / rowTexels);
        if (rowTexels > PAGE_TEXELS || rows > PAGE_TEXELS)
            throw new RangeError(`VRAM: a ${rowTexels}x${rows} texture is larger than a texture page`);
        if (tex.vram) {
            this.keep(tex, rowTexels, rows, depth);
            return tex;
        }
        let t = this.texelPlaces.get(tex.texels) ?? null;
        if (!t) {
            t = this.findTexels(rowTexels, rows, depth, tex);
            if (!t)
                throw new RangeError(`VRAM full: no room for a ${rowTexels}x${rows} texture at depth ${depth}`);
            this.texelPlaces.set(tex.texels, t);
        }
        let c = depth === 15 ? { x: 0, y: 0 } : (this.clutPlaces.get(tex.clut) ?? null);
        if (!c) {
            c = this.findClut(depth === 4 ? 16 : 256, tex.clut);
            if (!c)
                throw new RangeError(`VRAM full: no room for a ${depth === 4 ? 16 : 256}-color table`);
            this.clutPlaces.set(tex.clut, c);
        }
        return { ...tex, vram: { x: t.x, y: t.y, clutX: c.x, clutY: c.y } };
    }
    // Takes a texture's own place: inside VRAM and one page, its table on a 16-unit
    // boundary, neither over anything else (places already taken by the same texels or
    // table are shared).
    keep(tex, w, h, depth) {
        const { x, y, clutX, clutY } = tex.vram, uw = unitsFor(w, depth), px = x - (x % PAGE_UNITS), py = y < 256 ? 0 : 256, at = `a ${w}x${h} texture at ${x},${y}`;
        if (x - px + uw > unitsFor(PAGE_TEXELS, depth) || y - py + h > PAGE_TEXELS)
            throw new RangeError(`VRAM: ${at} crosses a texture page`);
        const t = this.texelPlaces.get(tex.texels);
        if (!t || t.x !== x || t.y !== y) {
            if (!this.reserve('texture', x, y, uw, h, tex))
                throw new RangeError(`VRAM: ${at} overlaps something else`);
            this.texelPlaces.set(tex.texels, { x, y });
        }
        if (depth === 15)
            return;
        const n = depth === 4 ? 16 : 256, c = this.clutPlaces.get(tex.clut);
        if (c && c.x === clutX && c.y === clutY)
            return;
        if (clutX % 16 || !this.reserve('clut', clutX, clutY, n, 1, tex.clut))
            throw new RangeError(`VRAM: a ${n}-color table at ${clutX},${clutY} overlaps or is misaligned`);
        this.clutPlaces.set(tex.clut, { x: clutX, y: clutY });
    }
    // Bytes used by kind, free, and the texture pages in use.
    report() {
        const bytes = { picture: 0, texture: 0, clut: 0 };
        const pages = new Map();
        for (const a of this.areas) {
            bytes[a.kind] += a.w * a.h * 2;
            if (a.kind === 'texture') {
                const px = a.x - (a.x % PAGE_UNITS), py = a.y < 256 ? 0 : 256;
                pages.set(`${px},${py}`, [px, py]);
            }
        }
        const used = bytes.picture + bytes.texture + bytes.clut;
        return {
            pictures: bytes.picture,
            textures: bytes.texture,
            cluts: bytes.clut,
            free: VRAM_WIDTH * VRAM_HEIGHT * 2 - used,
            pages: [...pages.values()].sort((p, q) => p[1] - q[1] || p[0] - q[0]),
        };
    }
    // The layout as a 1024 x 512 RGBA picture, one pixel per unit, for debug views: pictures
    // dark blue, each texture unit in the color of its first texel, color tables in their
    // colors, free memory black.
    picture() {
        const out = new Uint8ClampedArray(VRAM_WIDTH * VRAM_HEIGHT * 4);
        for (let i = 3; i < out.length; i += 4)
            out[i] = 255;
        for (const a of this.areas)
            for (let y = 0; y < a.h; y++)
                for (let x = 0; x < a.w; x++) {
                    const c = areaColor(a, x, y);
                    const o = ((a.y + y) * VRAM_WIDTH + a.x + x) * 4;
                    const ch = (v) => (v << 3) | (v >> 2);
                    out[o] = c < 0 ? 24 : ch(c & 31);
                    out[o + 1] = c < 0 ? 32 : ch((c >> 5) & 31);
                    out[o + 2] = c < 0 ? 72 : ch((c >> 10) & 31);
                }
        return out;
    }
    // Marks a w x h unit area at (x, y) as kind, if it is in VRAM and free.
    reserve(kind, x, y, w, h, source) {
        if (x < 0 || y < 0 || x + w > VRAM_WIDTH || y + h > VRAM_HEIGHT)
            return false;
        if (this.blocked(x, y, w, h) >= 0)
            return false;
        this.areas.push(source ? { kind, x, y, w, h, source } : { kind, x, y, w, h });
        const id = this.areas.length, c0 = Math.floor(x / CELL), c1 = Math.ceil((x + w) / CELL);
        for (let r = y; r < y + h; r++)
            this.cells.fill(id, r * COLS + c0, r * COLS + c1);
        return true;
    }
    // The rightmost taken cell column in the area, or -1 when it is all free.
    blocked(x, y, w, h) {
        const c0 = Math.floor(x / CELL), c1 = Math.ceil((x + w) / CELL);
        let worst = -1;
        for (let r = y; r < y + h; r++)
            for (let c = c1 - 1; c > worst && c >= c0; c--)
                if (this.cells[r * COLS + c]) {
                    worst = c;
                    break;
                }
        return worst;
    }
    // The first free place for a texture inside one page, at a multiple of its size: pages
    // left to right, top row of pages first.
    findTexels(w, h, depth, tex) {
        const span = unitsFor(PAGE_TEXELS, depth), uw = unitsFor(w, depth), ax = unitsFor(w, depth), ay = pow2(h) ? h : 1;
        for (const py of [0, 256])
            for (let px = 0; px + span <= VRAM_WIDTH; px += PAGE_UNITS)
                for (let oy = 0; oy + h <= PAGE_TEXELS; oy += ay)
                    for (let ox = 0, step = Math.max(ax, CELL); ox + uw <= span; ox += step) {
                        if (px + ox + uw > VRAM_WIDTH)
                            break;
                        const b = this.blocked(px + ox, py + oy, uw, h);
                        if (b < 0 && this.reserve('texture', px + ox, py + oy, uw, h, tex))
                            return { x: px + ox, y: py + oy };
                        // Every place up to the taken cell overlaps it too: go past it.
                        if (b >= 0)
                            ox = Math.max(ox, Math.ceil(((b + 1) * CELL - px) / step) * step - step);
                    }
        return null;
    }
    // The first free place for a color table of n units: bottom row up, left to right.
    findClut(n, clut) {
        for (let y = VRAM_HEIGHT - 1; y >= 0; y--)
            for (let x = 0; x + n <= VRAM_WIDTH; x += 16)
                if (this.reserve('clut', x, y, n, 1, clut))
                    return { x, y };
        return null;
    }
}
// The BGR555 color shown for unit (x, y) of an area, or -1 for a picture.
function areaColor(a, x, y) {
    if (a.kind === 'picture' || !a.source)
        return -1;
    if (a.source instanceof Uint16Array)
        return a.source[x] & 0x7fff;
    const t = a.source, tx = Math.floor((x * 16) / bitsOf(depthOf(t)));
    return t.clut[t.texels[(y << t.shift) + tx] ?? 0] & 0x7fff;
}
// Places a set of textures (and the pictures, if given) in a new layout, in order. Throws
// a RangeError naming the first that does not fit. For build tools and tests.
function packVram(textures, o = {}) {
    const layout = new VramLayout();
    if (o.width !== undefined)
        layout.framebuffers(o.width, o.height ?? 240, o);
    return { layout, textures: textures.map((t) => layout.place(t)) };
}
export { VramLayout, packVram, VRAM_WIDTH, VRAM_HEIGHT, unitsFor };
