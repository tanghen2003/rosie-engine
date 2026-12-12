const TILE_BYTES = 16;
function pixelOf(rows, x, y) {
    const row = rows[y];
    if (typeof row === 'string') {
        const ch = row[x];
        const c = ch === '.' ? 0 : ch.charCodeAt(0) - 48;
        if (!(c >= 0 && c <= 3))
            throw new RangeError(`tile pixel '${ch}' at ${x},${y}`);
        return c;
    }
    const c = row[x];
    if (!(Number.isInteger(c) && c >= 0 && c <= 3))
        throw new RangeError(`tile pixel ${c} at ${x},${y}`);
    return c;
}
// Drawn rows → the 16 bytes of the tile.
function encodeTile(rows) {
    if (rows.length !== 8 || rows.some((r) => r.length !== 8))
        throw new RangeError('tile is not 8x8');
    const out = new Uint8Array(TILE_BYTES);
    for (let y = 0; y < 8; y++) {
        let lo = 0, hi = 0;
        for (let x = 0; x < 8; x++) {
            const c = pixelOf(rows, x, y);
            lo |= (c & 1) << (7 - x);
            hi |= (c >> 1) << (7 - x);
        }
        out[y] = lo;
        out[y + 8] = hi;
    }
    return out;
}
// Colour (0-3) of pixel (x, y) of the tile whose 16 bytes start at `offset`.
function tilePixel(bytes, offset, x, y) {
    const bit = 7 - x;
    return ((bytes[offset + y] >> bit) & 1) | (((bytes[offset + y + 8] >> bit) & 1) << 1);
}
// The tile at `offset` as 8 rows of 8 colours.
function decodeTile(bytes, offset = 0) {
    return Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => tilePixel(bytes, offset, x, y)));
}
function tileOffset(table, index) {
    if (table !== 0 && table !== 1)
        throw new RangeError(`pattern table ${table}`);
    if (!Number.isInteger(index) || index < 0 || index > 255)
        throw new RangeError(`tile ${index}`);
    return table * 4096 + index * TILE_BYTES;
}
// Writes a drawn tile into pattern table 0 or 1 of the PPU.
function setTile(ppu, table, index, rows) {
    ppu.write(tileOffset(table, index), encodeTile(rows));
}
function readTile(ppu, table, index) {
    return decodeTile(ppu.chr, tileOffset(table, index));
}
export { TILE_BYTES, encodeTile, decodeTile, tilePixel, setTile, readTile };
