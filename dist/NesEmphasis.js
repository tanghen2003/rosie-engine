const EMPHASIS_ATTENUATION = 209;
// The colour index (0..63) the PPU puts out for a palette RAM value.
function maskedIndex(value, greyscale = false) {
    return value & (greyscale ? 0x30 : 0x3f);
}
// One colour of emphasis set `emphasis` (0..7) derived from a 64-colour system palette.
function emphasise(rgb, emphasis) {
    const e = emphasis & 7;
    if (!e)
        return rgb;
    // A channel is dimmed when any bit but its own is set (once, however many).
    const dim = (c, bit) => (e & ~bit ? (c * EMPHASIS_ATTENUATION) >> 8 : c);
    return [dim(rgb[0], 1), dim(rgb[1], 2), dim(rgb[2], 4)];
}
// The colour shown for a palette RAM value under a mask's greyscale and emphasis bits.
function maskedColor(system, value, mask = {}) {
    const i = maskedIndex(value, mask.greyscale), e = (mask.emphasis ?? 0) & 7;
    if (system.length >= 512)
        return system[e * 64 + i];
    return emphasise(system[i], e);
}
// A 512-colour system palette (eight emphasis sets) derived from a 64-colour one.
function withEmphasis(system) {
    if (system.length < 64)
        throw new RangeError('system palette needs 64 colors');
    const out = [];
    for (let e = 0; e < 8; e++)
        for (let i = 0; i < 64; i++)
            out.push(emphasise(system[i], e));
    return out;
}
export { EMPHASIS_ATTENUATION, maskedIndex, maskedColor, withEmphasis };
