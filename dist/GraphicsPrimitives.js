/** @deprecated Legacy, kept for existing games; use tilePixel with the flips from spriteOptions(attr). */
function spritePatternPixel(chr, tile, x, y, attr) {
    const row = attr & 128 ? 7 - y : y, bit = attr & 64 ? x : 7 - x, off = tile * 16;
    return ((chr[off + row] >> bit) & 1) | (((chr[off + row + 8] >> bit) & 1) << 1);
}
export { spritePatternPixel };
