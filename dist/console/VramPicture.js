import { VRAM_HEIGHT, VRAM_WIDTH } from '../VramLayout.js';
function vramPicture(vram, areas = []) {
    const out = new Uint8ClampedArray(VRAM_WIDTH * VRAM_HEIGHT * 4), u = vram.units;
    for (let i = 0; i < u.length; i++) {
        const c = u[i], r = c & 31, g = (c >> 5) & 31, b = (c >> 10) & 31;
        out[i * 4] = (r << 3) | (r >> 2);
        out[i * 4 + 1] = (g << 3) | (g >> 2);
        out[i * 4 + 2] = (b << 3) | (b >> 2);
        out[i * 4 + 3] = 255;
    }
    for (const a of areas) {
        const depth = a.kind === 'texture' ? (a.source.depth ?? 4) : 15;
        if (depth === 15)
            continue;
        for (let y = a.y; y < a.y + a.h; y++)
            for (let x = a.x; x < a.x + a.w; x++) {
                // The unit's first index, spread over the gray levels.
                const c = u[y * VRAM_WIDTH + x], level = depth === 4 ? (c & 15) * 17 : c & 255, o = (y * VRAM_WIDTH + x) * 4;
                out[o] = out[o + 1] = out[o + 2] = level;
            }
    }
    return out;
}
export { vramPicture };
