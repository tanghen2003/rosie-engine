const SPRITE_FLIP_X = 0x40;
const SPRITE_FLIP_Y = 0x80;
const SPRITE_BEHIND = 0x20;
const OAM_SPRITES = 64;
function spriteAttr(look = 0) {
    if (typeof look === 'number') {
        if (!Number.isInteger(look) || look < 0 || look > 255)
            throw new RangeError(`attr ${look}`);
        return look & 0xe3;
    }
    const palette = look.palette ?? 0;
    if (!Number.isInteger(palette) || palette < 0 || palette > 3)
        throw new RangeError(`palette ${palette}`);
    return (palette |
        (look.behind ? SPRITE_BEHIND : 0) |
        (look.flipX ? SPRITE_FLIP_X : 0) |
        (look.flipY ? SPRITE_FLIP_Y : 0));
}
function spriteOptions(attr) {
    return {
        palette: attr & 3,
        behind: (attr & SPRITE_BEHIND) !== 0,
        flipX: (attr & SPRITE_FLIP_X) !== 0,
        flipY: (attr & SPRITE_FLIP_Y) !== 0,
    };
}
class SpriteList {
    constructor(options = {}) {
        this.list = [];
        // Sprites refused because 64 were already listed.
        this.dropped = 0;
        this.top = options.visible?.top ?? 0;
        this.bottom = options.visible?.bottom ?? 239;
    }
    get entries() {
        return this.list;
    }
    get length() {
        return this.list.length;
    }
    clear() {
        this.list.length = 0;
        this.dropped = 0;
    }
    // One sprite at screen position (x, y). Returns false when it is outside the visible lines
    // or the list is full (64).
    add(x, y, tile, look = 0) {
        if (!Number.isInteger(tile) || tile < 0 || tile > 255)
            throw new RangeError(`tile ${tile}`);
        const attr = spriteAttr(look);
        if (y < this.top || y > this.bottom)
            return false;
        if (this.list.length >= OAM_SPRITES) {
            this.dropped++;
            return false;
        }
        this.list.push({ x, y: y - 1, tile, attr, slot: this.list.length });
        return true;
    }
    // A character made of parts around anchor (x, y). `options` flips the whole character
    // and sets palette / behind for parts that do not set their own. Returns how many parts
    // were added.
    addMeta(x, y, parts, options = {}) {
        const height = options.height ?? 8;
        const whole = spriteAttr({ palette: options.palette, behind: options.behind });
        const toggle = (options.flipX ? SPRITE_FLIP_X : 0) | (options.flipY ? SPRITE_FLIP_Y : 0);
        let added = 0;
        for (const p of parts) {
            // A part's own byte keeps its palette; the character's `behind` applies to every part.
            const own = p.attr === undefined ? whole : spriteAttr(p.attr) | (options.behind ? SPRITE_BEHIND : 0);
            const px = options.flipX ? -p.dx - 8 : p.dx, py = options.flipY ? -p.dy - height : p.dy;
            if (this.add(x + px, y + py, p.tile, own ^ toggle))
                added++;
        }
        return added;
    }
    // Writes the list to the PPU's OAM (unused entries hidden), as setOamEntries does.
    commit(ppu) {
        ppu.setOamEntries(this.list);
    }
}
export { SpriteList, spriteAttr, spriteOptions, SPRITE_FLIP_X, SPRITE_FLIP_Y, SPRITE_BEHIND, };
