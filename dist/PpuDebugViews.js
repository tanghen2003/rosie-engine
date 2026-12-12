const PLANE_WIDTH = 512;
const PLANE_HEIGHT = 480;
const SPRITE_LINE_LIMIT = 8;
function put(out, o, rgb) {
    out[o] = rgb[0];
    out[o + 1] = rgb[1];
    out[o + 2] = rgb[2];
    out[o + 3] = 255;
}
// Palette RAM cell → RGB. Entry 0 of every palette shows the backdrop (cell 0).
function cellRgb(ppu, system, cell) {
    return system[ppu.palette[cell & 3 ? cell : 0] & 0x3f];
}
function paletteColors(ppu, system) {
    return Array.from({ length: 32 }, (_, i) => system[ppu.palette[i] & 0x3f]);
}
// ppu.planeWidth x 480 RGBA: nametables 0 1 / 2 3 (then 4 5 / 6 7 on a 1024-wide plane),
// with attributes and the background pattern table.
function drawNametables(ppu, system, out = new Uint8ClampedArray(ppu.planeWidth * PLANE_HEIGHT * 4)) {
    const { chr, vram } = ppu;
    const planeWidth = ppu.planeWidth;
    const tableBase = ppu.control.backgroundTable * 4096;
    for (let nt = 0; nt < ppu.tables; nt++) {
        const page = ppu.tableOffset(nt);
        const ox = (nt >> 2) * 512 + (nt & 1) * 256, oy = ((nt >> 1) & 1) * 240;
        for (let ty = 0; ty < 30; ty++)
            for (let tx = 0; tx < 32; tx++) {
                const tile = vram[page + ty * 32 + tx];
                const attr = vram[page + 960 + (ty >> 2) * 8 + (tx >> 2)];
                const pal = ((attr >> ((tx & 2 ? 2 : 0) + (ty & 2 ? 4 : 0))) & 3) * 4;
                for (let fy = 0; fy < 8; fy++) {
                    const lo = chr[tableBase + tile * 16 + fy], hi = chr[tableBase + tile * 16 + fy + 8];
                    let o = ((oy + ty * 8 + fy) * planeWidth + ox + tx * 8) * 4;
                    for (let bit = 7; bit >= 0; bit--, o += 4) {
                        const c = ((lo >> bit) & 1) | (((hi >> bit) & 1) << 1);
                        put(out, o, cellRgb(ppu, system, c ? pal + c : 0));
                    }
                }
            }
    }
    return out;
}
// 128x128 RGBA of pattern table `table` (0 or 1) in palette `palette` (0-3 background,
// 4-7 sprites).
function drawPatternTable(ppu, table, palette, system, out = new Uint8ClampedArray(128 * 128 * 4)) {
    if (!Number.isInteger(palette) || palette < 0 || palette > 7)
        throw new RangeError('palette 0-7');
    const colors = [0, 1, 2, 3].map((c) => cellRgb(ppu, system, palette * 4 + c));
    for (let tile = 0; tile < 256; tile++) {
        const base = table * 4096 + tile * 16;
        const ox = (tile & 15) * 8, oy = (tile >> 4) * 8;
        for (let fy = 0; fy < 8; fy++) {
            const lo = ppu.chr[base + fy], hi = ppu.chr[base + fy + 8];
            for (let fx = 0; fx < 8; fx++) {
                const bit = 7 - fx;
                put(out, ((oy + fy) * 128 + ox + fx) * 4, colors[((lo >> bit) & 1) | (((hi >> bit) & 1) << 1)]);
            }
        }
    }
    return out;
}
function scrollSegments(ppu) {
    const starts = [0, ...ppu.scrollSplits.map((s) => s.line)];
    return starts.map((line, i) => {
        const { x, y } = ppu.scrollAt(line);
        return {
            line,
            end: starts[i + 1] ?? ppu.height,
            x,
            y: (((y + line) % PLANE_HEIGHT) + PLANE_HEIGHT) % PLANE_HEIGHT,
        };
    });
}
// OAM entries that are on screen. y is the screen row of the sprite's top line (OAM y + 1).
function spriteBoxes(ppu) {
    const height = ppu.control.spriteHeight;
    const out = [];
    for (let i = 0; i < 64; i++) {
        const y = ppu.spriteY(i) + 1;
        if (y >= ppu.height)
            continue;
        out.push({
            index: i,
            x: ppu.spriteX(i),
            y,
            width: 8,
            height,
            tile: ppu.oam[i * 4 + 1],
            attributes: ppu.oam[i * 4 + 2],
        });
    }
    return out;
}
// Number of sprites covering each scanline of the picture.
function spritesPerLine(ppu) {
    const counts = new Uint8Array(ppu.height);
    for (const s of spriteBoxes(ppu))
        for (let y = s.y; y < Math.min(ppu.height, s.y + s.height); y++)
            counts[y]++;
    return counts;
}
export { PLANE_WIDTH, PLANE_HEIGHT, SPRITE_LINE_LIMIT, paletteColors, drawNametables, drawPatternTable, scrollSegments, spriteBoxes, spritesPerLine, };
