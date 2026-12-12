const PALETTE_BASE = 0x3f00;
function checkColor(c) {
    if (!Number.isInteger(c) || c < 0 || c > 0x3f)
        throw new RangeError(`colour ${c}`);
}
function checkGroup(i) {
    if (!Number.isInteger(i) || i < 0 || i > 3)
        throw new RangeError(`palette ${i}`);
}
// Index (0-31) of colour `color` (0-3) in background or sprite palette `group` (0-3).
function paletteIndex(kind, group, color) {
    checkGroup(group);
    if (!Number.isInteger(color) || color < 0 || color > 3)
        throw new RangeError(`colour ${color}`);
    return (kind === 'sprite' ? 16 : 0) + group * 4 + color;
}
function writePaletteEntries(ppu, index, colors) {
    if (!Number.isInteger(index) || index < 0 || index + colors.length > 32)
        throw new RangeError(`palette entries ${index}+${colors.length}`);
    colors.forEach(checkColor);
    ppu.write(PALETTE_BASE + index, colors);
}
function setBackdrop(ppu, color) {
    writePaletteEntries(ppu, 0, [color]);
}
// Colours 1-3 of a palette.
function setBackgroundPalette(ppu, group, colors) {
    writePaletteEntries(ppu, paletteIndex('background', group, 1), colors);
}
function setSpritePalette(ppu, group, colors) {
    writePaletteEntries(ppu, paletteIndex('sprite', group, 1), colors);
}
// All palettes at once. Palettes not given (or null) get the backdrop in all four
// entries; the unused entry 0 of each palette is set to the backdrop too, so the RAM
// holds no stray values.
function setPalettes(ppu, set) {
    checkColor(set.backdrop);
    const entries = [];
    for (const list of [set.background ?? [], set.sprites ?? []]) {
        if (list.length > 4)
            throw new RangeError('at most 4 palettes of each kind');
        for (let g = 0; g < 4; g++) {
            const colors = list[g] ?? null;
            if (colors && colors.length !== 3)
                throw new RangeError('a palette has 3 colours');
            entries.push(set.backdrop, ...(colors ?? [set.backdrop, set.backdrop, set.backdrop]));
        }
    }
    writePaletteEntries(ppu, 0, entries);
}
export { paletteIndex, writePaletteEntries, setBackdrop, setBackgroundPalette, setSpritePalette, setPalettes, };
