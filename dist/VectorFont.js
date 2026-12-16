// Smooth text for HUDs and titles, drawn into a Framebuffer15: a stroke font (SANS_STROKES
// by default) rendered once at a chosen size into small glyph pictures, then copied to the
// screen like sprites. Each glyph pixel is empty, an edge or solid, from how much of it the
// strokes cover (4 x 4 samples); edges are mixed half and half with the picture, the way
// 32-bit games softened their fonts with semi-transparency. Glyphs are made the first time
// they are drawn. Letters a-z draw as their capitals; characters the font lacks draw as
// spaces. All the steps are plain arithmetic, so the pixels are the same everywhere.
import { rgb15 } from './Framebuffer15.js';
import { blend15 } from './PolySpans.js';
import { FILL_SEMI, FILL_TEXTURE } from './PolyLimits.js';
import { SANS_STROKES } from './VectorGlyphs.js';
const SOLID = 9, // of 16 samples covered
EDGE = 3;
class VectorFont {
    constructor(size, o = {}, glyphs = SANS_STROKES) {
        this.glyphs = glyphs;
        this.cache = new Map();
        if (!Number.isInteger(size) || size < 4)
            throw new RangeError(`font size ${size}`);
        this.size = size;
        this.weight = o.weight ?? Math.max(1, size / 7);
        this.tracking = o.tracking ?? 0;
        if (!(this.weight > 0))
            throw new RangeError(`stroke weight ${this.weight}`);
        if (!glyphs[' '])
            throw new RangeError("a stroke font needs a ' ' glyph");
    }
    // Width in pixels of a text: the pen's travel, without the last letter's tracking.
    textWidth(text) {
        let w = 0;
        for (const ch of text)
            w += this.raster(ch).advance;
        return text.length ? w - this.tracking : 0;
    }
    // Draws text with the top of its capitals at y; x 'center' centers it on the picture.
    draw(fb, text, x, y, o = {}) {
        const color = o.color ?? rgb15(232, 236, 244), shadow = o.shadow === undefined ? rgb15(4, 6, 12) : o.shadow, left = x === 'center' ? (fb.width - this.textWidth(text)) >> 1 : x, off = Math.max(1, Math.round(this.size / 12));
        const passes = shadow === null ? [] : [[shadow, off]];
        passes.push([color, 0]);
        for (const [ink, d] of passes) {
            let pen = left;
            for (const ch of text) {
                const r = this.raster(ch);
                stamp(fb, r, pen + d, y + d, ink);
                pen += r.advance;
            }
        }
    }
    // The glyph for a character at this size, made on first use.
    raster(ch) {
        const key = this.glyphs[ch] ? ch : this.glyphs[ch.toUpperCase()] ? ch.toUpperCase() : ' ';
        let r = this.cache.get(key);
        if (!r) {
            r = rasterize(this.glyphs[key], this.size, this.weight);
            r.advance += this.tracking;
            this.cache.set(key, r);
        }
        return r;
    }
}
// Renders one glyph: every pixel near a stroke takes 4 x 4 samples and counts those within
// half the weight of a stroke.
function rasterize(glyph, size, weight) {
    const k = size / 100, rad = weight / 2, segs = [];
    for (const line of glyph.strokes) {
        const pts = line.map(([x, y]) => [x * k, y * k]);
        if (pts.length === 1)
            segs.push([pts[0][0], pts[0][1], pts[0][0], pts[0][1]]);
        for (let i = 1; i < pts.length; i++)
            segs.push([pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]]);
    }
    const advance = Math.round(glyph.advance * k);
    if (!segs.length)
        return { levels: new Uint8Array(0), w: 0, h: 0, dx: 0, dy: 0, advance };
    const xs = segs.flatMap((s) => [s[0], s[2]]), ys = segs.flatMap((s) => [s[1], s[3]]);
    const dx = Math.floor(Math.min(...xs) - rad), dy = Math.floor(Math.min(...ys) - rad), w = Math.ceil(Math.max(...xs) + rad) - dx, h = Math.ceil(Math.max(...ys) + rad) - dy;
    const levels = new Uint8Array(w * h);
    for (let py = 0; py < h; py++)
        for (let px = 0; px < w; px++) {
            const n = covered(segs, dx + px, dy + py, rad * rad);
            levels[py * w + px] = n >= SOLID ? 2 : n >= EDGE ? 1 : 0;
        }
    return { levels, w, h, dx, dy, advance };
}
// How many of pixel (x, y)'s 16 samples lie within sqrt(r2) of a segment. A pixel whose
// center is more than half a diagonal outside or inside the stroke's edge is all one way.
function covered(segs, x, y, r2) {
    let near = Infinity;
    for (const s of segs)
        near = Math.min(near, dist2(s, x + 0.5, y + 0.5));
    const d = Math.sqrt(near), r = Math.sqrt(r2);
    if (d >= r + 0.71)
        return 0;
    if (d <= r - 0.71)
        return 16;
    let n = 0;
    for (let j = 0; j < 4; j++)
        for (let i = 0; i < 4; i++) {
            const sx = x + (i + 0.5) / 4, sy = y + (j + 0.5) / 4;
            if (segs.some((s) => dist2(s, sx, sy) <= r2))
                n++;
        }
    return n;
}
// Squared distance from (x, y) to segment s = [x0, y0, x1, y1].
function dist2(s, x, y) {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = s;
    const vx = x1 - x0, vy = y1 - y0, len = vx * vx + vy * vy;
    const t = len ? Math.max(0, Math.min(1, ((x - x0) * vx + (y - y0) * vy) / len)) : 0;
    const ex = x0 + t * vx - x, ey = y0 + t * vy - y;
    return ex * ex + ey * ey;
}
// Copies a glyph to the picture with its pen at (x, y), clipped: solid pixels in color,
// edges mixed half and half.
// For the hardware check, a glyph is one textured, semi-transparent sprite (the consoles
// drew text from glyphs kept in a texture).
function stamp(fb, r, x, y, color) {
    const ox = x + r.dx, oy = y + r.dy, p = fb.pixels;
    if (fb.meter &&
        r.w &&
        !fb.meter.sprite(ox, oy, r.w, r.h, FILL_TEXTURE | FILL_SEMI, fb.clippedArea(ox, oy, r.w, r.h)))
        return;
    fb.gpu?.area(ox, oy, ox + r.w, oy + r.h);
    for (let j = Math.max(0, fb.cy0 - oy); j < Math.min(r.h, fb.cy1 - oy); j++) {
        const row = (oy + j) * fb.width;
        for (let i = Math.max(0, fb.cx0 - ox); i < Math.min(r.w, fb.cx1 - ox); i++) {
            const l = r.levels[j * r.w + i];
            if (l === 2)
                p[row + ox + i] = color;
            else if (l === 1)
                p[row + ox + i] = blend15(p[row + ox + i], color, 1);
        }
    }
}
export { VectorFont };
