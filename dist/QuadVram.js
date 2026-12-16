// The quad chip's memory as a budget: 512 KiB for commands, textures and color tables. It
// keeps where each thing lies and how much room is left, not the texels themselves, which
// are drawn from the game's arrays (snapshots copy what is in them). Loading checks a texture against the chip's rules:
// 8 to 504 texels wide in steps of 8, 1 to 255 high, and no number past its colors.
import { ArrayBook } from './ArrayBook.js';
const QUAD_VRAM_BYTES = 512 * 1024;
const TABLE_BYTES = 32;
// Everything starts on a multiple of this.
const ALIGN = 32;
class QuadVram {
    // `reserved` bytes at the start are kept for commands.
    constructor(reserved = 0, book = new ArrayBook()) {
        this.reserved = reserved;
        this.book = book;
        // Where each texel array and color table lies, in bytes, by its name in the book.
        this.places = new Map();
        if (!Number.isInteger(reserved) || reserved < 0 || reserved > QUAD_VRAM_BYTES)
            throw new RangeError(`quad memory with ${reserved} bytes reserved`);
        this.next = align(reserved);
    }
    get used() {
        return this.next;
    }
    get free() {
        return QUAD_VRAM_BYTES - this.next;
    }
    // Finds room for a texture, and its table if it has one; what is loaded already stays
    // where it is. The texture's address. Throws when it does not fit.
    load(tex) {
        const at = this.find(tex.texels);
        const table = 'table' in tex && this.find(tex.table) === undefined ? tex.table : null;
        if (at === undefined)
            checkLoad(tex);
        const bytes = at === undefined ? align(textureBytes(tex)) : 0;
        const need = bytes + (table ? TABLE_BYTES : 0);
        if (need > this.free)
            throw new RangeError(`quad memory full: a ${tex.w}x${tex.h} texture needs ${need} bytes, ${this.free} are free`);
        if (table)
            this.place(table, TABLE_BYTES);
        return at ?? this.place(tex.texels, bytes);
    }
    has(tex) {
        return this.holds(tex.texels) && (!('table' in tex) || this.holds(tex.table));
    }
    // Forgets every texture and table.
    clear() {
        this.places.clear();
        this.next = align(this.reserved);
    }
    snapshot() {
        const places = [...this.places];
        return {
            used: this.next,
            places: places.map(([name, { at }]) => [name, at]),
            arrays: this.book.save(places.map(([, { what }]) => what)),
        };
    }
    restore(s) {
        if (!Number.isInteger(s.used) || s.used < this.reserved || s.used > QUAD_VRAM_BYTES)
            throw new RangeError(`quad snapshot with ${String(s.used)} bytes used`);
        this.book.load(s.arrays);
        this.places.clear();
        for (const [name, at] of s.places) {
            const what = this.book.get(name);
            if (what instanceof Uint32Array)
                throw new RangeError(`quad snapshot array ${name}`);
            this.places.set(name, { at, what });
        }
        this.next = s.used;
    }
    holds(what) {
        const name = this.book.nameOf(what);
        return name !== undefined && this.places.has(name);
    }
    // Where an array lies. One that a snapshot brought is changed for the game's own.
    find(what) {
        const p = this.places.get(this.book.add(what));
        if (p)
            p.what = what;
        return p?.at;
    }
    place(what, bytes) {
        const at = this.next;
        this.places.set(this.book.add(what), { at, what });
        this.next += bytes;
        return at;
    }
}
const align = (bytes) => Math.ceil(bytes / ALIGN) * ALIGN;
// 4 bits a texel for 16 colors, 8 for more, 16 for colors of their own.
function textureBytes(tex) {
    const texels = tex.w * tex.h;
    if ('table' in tex)
        return texels / 2;
    return 'colors' in tex ? (tex.colors === 16 ? texels / 2 : texels) : texels * 2;
}
function checkLoad(tex) {
    const { w, h, texels } = tex;
    if (!Number.isInteger(w) || w < 8 || w > 504 || w % 8 || !Number.isInteger(h) || h < 1 || h > 255)
        throw new RangeError(`quad texture ${w}x${h}: 8 to 504 wide by 8s, 1 to 255 high`);
    if (texels.length !== w * h)
        throw new RangeError(`quad texture of ${texels.length} texels`);
    const colors = 'table' in tex ? 16 : 'colors' in tex ? tex.colors : 65536;
    if (![16, 64, 128, 256, 65536].includes(colors))
        throw new RangeError(`quad texture of ${colors} colors`);
    const past = texels.findIndex((t) => t >= colors);
    if (past >= 0)
        throw new RangeError(`quad texel ${texels[past]} of ${colors} colors`);
}
export { QuadVram, QUAD_VRAM_BYTES, textureBytes };
