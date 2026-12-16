// What a background plane is made of: 8 x 8 cells of color numbers, and a map of characters
// (one cell, or 2 x 2 of them) that repeats in both directions. Also the options every
// plane shares, and the checks on all of them.
const CHAR_MAX = 0x7fff, CHAR_FLIP_X = 0x40000000, CHAR_FLIP_Y = 0x80000000;
// A map entry: the character's first cell, its palette (0..127) and flips.
function planeChar(cell, o = {}) {
    const palette = whole(o.palette ?? 0, 'palette', 0, 127);
    whole(cell, 'cell', 0, CHAR_MAX);
    return (cell | (palette << 16) | (o.flipX ? CHAR_FLIP_X : 0) | (o.flipY ? CHAR_FLIP_Y : 0)) >>> 0;
}
// v, if it is a whole number from lo to hi.
function whole(v, name, lo, hi) {
    if (!Number.isInteger(v) || v < lo || v > hi)
        throw new RangeError(`plane ${name} ${v}, not a whole number from ${lo} to ${hi}`);
    return v;
}
const pow2 = (v) => Number.isInteger(v) && v > 0 && (v & (v - 1)) === 0;
function checkMap(map, cells, side) {
    const { width, height, size, chars } = map;
    if (size !== 8 && size !== 16)
        throw new RangeError(`plane character size ${String(size)}`);
    if (!pow2(width) || !pow2(height) || width * size > side || height * size > side)
        throw new RangeError(`plane map ${width}x${height}: powers of two, at most ${side} pixels`);
    if (chars.length !== width * height)
        throw new RangeError(`plane map ${width}x${height} with ${chars.length} characters`);
    if (![16, 256, 2048].includes(cells.colors) || cells.pixels.length % 64)
        throw new RangeError(`plane cells: ${cells.colors} colors, ${cells.pixels.length} pixels`);
}
function checkLayer(o) {
    whole(o.priority, 'priority', 0, 7);
    if (o.mix !== undefined)
        whole(o.mix, 'mix', 0, 31);
    if (o.offset !== undefined && o.offset !== 'a' && o.offset !== 'b')
        throw new RangeError(`plane offset ${String(o.offset)}`);
}
function checkPerRow(v, name, count) {
    if (v && v.length !== count)
        throw new RangeError(`plane ${name}: ${v.length} of ${count}`);
}
export { planeChar, whole, checkMap, checkLayer, checkPerRow, CHAR_MAX, CHAR_FLIP_X, CHAR_FLIP_Y, };
