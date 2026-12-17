import { visitSlotRange } from '@rosie-engine/core';
const OAM_CAPACITY = 64;
/** @deprecated Legacy, kept for existing games; use SPRITE_FLIP_X. */
const OAM_FLIP_X = 64;
/** @deprecated Legacy, kept for existing games; use SPRITE_FLIP_Y. */
const OAM_FLIP_Y = 128;
/** @deprecated Legacy, kept for existing games; use SPRITE_BEHIND. */
const OAM_BEHIND_BACKGROUND = 32;
/** @deprecated Legacy, kept for existing games; use SpriteList (add / addMeta, 64-sprite limit and dropped count). */
function buildOam(objects, overlay, options) {
    const capacity = options.capacity ?? OAM_CAPACITY;
    const result = [];
    const add = (e) => {
        if (result.length < capacity)
            result.push(e);
    };
    if (options.reverse)
        overlay.forEach(add);
    const bySlot = Array(options.slots);
    for (const o of objects) {
        if (!Number.isInteger(o.slot) || o.slot < 0 || o.slot >= options.slots)
            throw new RangeError('invalid OAM slot');
        if (bySlot[o.slot])
            throw new Error('duplicate OAM slot');
        bySlot[o.slot] = o;
    }
    const last = options.slots - 1;
    visitSlotRange(options.slots, options.reverse ? last : 0, options.reverse ? 0 : last, (slot) => {
        if (result.length >= capacity)
            return false;
        const o = bySlot[slot];
        if (!o)
            return true;
        for (const p of o.visit ? o.visit() : o.parts) {
            if (result.length >= capacity)
                break;
            const sx = o.x + (o.flip ? -p.dx - 8 : p.dx);
            if (sx < 0 || sx > 255)
                continue;
            add({
                x: sx,
                y: (o.y + p.dy) & 255,
                tile: p.tile,
                attr: (p.attr ^ (o.flip ? OAM_FLIP_X : 0)) | (o.behind ? OAM_BEHIND_BACKGROUND : 0),
                slot: o.slot,
            });
        }
        return true;
    });
    if (!options.reverse)
        overlay.forEach(add);
    return result;
}
export { OAM_CAPACITY, OAM_FLIP_X, OAM_FLIP_Y, OAM_BEHIND_BACKGROUND, buildOam, };
