const HARDWARE_PER_LINE = 8;
// The first picture line on which the overflow flag is set, or null when it stays clear.
function nesSpriteOverflow(ppu, model = 'hardware') {
    if (model !== 'hardware' && model !== 'ideal')
        throw new RangeError(`overflow model ${model}`);
    const { oam, oamYHigh } = ppu;
    // The registers line by line; a cursor only when there are line writes.
    const cursor = ppu.lineWrites.length ? ppu.newLineCursor().start(ppu) : null, mask = (cursor ?? ppu).mask;
    const h = ppu.control.spriteHeight;
    for (let y = 1; y <= ppu.height; y++) {
        cursor?.advance(y - 1);
        if (!mask.showBackground && !mask.showSprites)
            continue;
        // A sprite whose OAM Y is `v` covers lines v + 1 .. v + h.
        const on = (v) => y - 1 - v >= 0 && y - 1 - v < h;
        let n = 0, found = 0;
        for (; n < 64 && found < HARDWARE_PER_LINE; n++)
            if (on(oam[n * 4] | (oamYHigh[n] << 8)))
                found++;
        if (model === 'ideal') {
            for (; n < 64; n++)
                if (on(oam[n * 4] | (oamYHigh[n] << 8)))
                    return y;
            continue;
        }
        for (let m = 0; n < 64; n++, m = (m + 1) & 3) {
            if (on(oam[n * 4 + m] | (oamYHigh[n] << 8)))
                return y;
        }
    }
    return null;
}
export { nesSpriteOverflow };
