// SoftwareRenderer: draws a StageFrame into pixels, exactly (integer steps throughout).
// The Stage's own render() uses it; StageGl draws the frames it cannot (StageFrame.software)
// through the Stage, and so through it.
import { fixedCos, fixedSin } from '@rosie-engine/core';
import { TILE_FLIP_X, TILE_FLIP_Y, TILE_FRONT, TILE_PALETTE, } from './Image2d.js';
import { covers, EMPTY_SPANS, tinted, lutFor, turnedBox, } from './StageFrame.js';
const widen5 = (v) => (v << 3) | (v >> 2);
// The colours for row y.
function colorsAt(rows, y) {
    const s = rows.starts;
    let k = s.length - 1;
    while (k > 0 && s[k] > y)
        k--;
    return rows.colors[k];
}
let keepWeight = false;
// d over s with weight a (0..256 = source only). The weights add up to 256, so each product
// stays below 2^32.
function blend(d, s, a) {
    // Drawing a mosaic command into its own buffer: keep the weight as the alpha.
    if (keepWeight)
        return ((s & 0xffffff) | ((a > 255 ? 255 : a) << 24)) >>> 0;
    const rb = ((((s & 0xff00ff) * a + (d & 0xff00ff) * (256 - a)) >>> 8) & 0xff00ff) >>> 0;
    const g = ((((s & 0xff00) * a + (d & 0xff00) * (256 - a)) >>> 8) & 0xff00) >>> 0;
    return (rb | g | 0xff000000) >>> 0;
}
// Bresenham from (x0, y0) to (x1, y1), both ends included: every backend draws the same
// pixels for a line.
function linePoints(x0, y0, x1, y1, each) {
    let x = x0, y = y0;
    const dx = Math.abs(x1 - x), dy = -Math.abs(y1 - y), sx = x < x1 ? 1 : -1, sy = y < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
        each(x, y);
        if (x === x1 && y === y1)
            break;
        const e2 = 2 * err;
        if (e2 >= dy) {
            err += dy;
            x += sx;
        }
        if (e2 <= dx) {
            err += dx;
            y += sy;
        }
    }
}
class SoftwareRenderer {
    // Draws one command into this.target (through a buffer for mosaic and windows).
    draw(c) {
        if (c.mosaic > 1 || c.window)
            return this.drawMosaic(c);
        if (c.kind === 'image') {
            if (c.angle === 0 && c.scale === 256)
                this.drawPlain(c);
            else
                this.drawTransformed(c);
        }
        else if (c.kind === 'tilemap') {
            if (c.affine)
                this.drawAffine(c);
            else
                this.drawTilemap(c);
        }
        else if (c.kind === 'rect')
            this.drawRect(c);
        else
            this.drawLine(c);
    }
    drawMosaic(c) {
        const W = this.width, n = c.mosaic, clip = c.clip;
        const buf = (this.mosaicBuf ?? (this.mosaicBuf = new Uint32Array(W * this.height)));
        // Block corners can sit above / left of the clip: clear from there.
        const bx0 = clip.x0 - (clip.x0 % n), by0 = clip.y0 - (clip.y0 % n);
        for (let y = by0; y < clip.y1; y++)
            buf.fill(0, y * W + bx0, y * W + clip.x1);
        const target = this.target, mk = this.mark, mv = this.markValue;
        this.target = buf;
        this.mark = null;
        keepWeight = true;
        try {
            this.draw({ ...c, mosaic: 1, window: null });
        }
        finally {
            keepWeight = false;
            this.target = target;
            this.mark = mk;
        }
        const win = c.window, spans = this.spans ?? EMPTY_SPANS(this.height);
        for (let y = clip.y0; y < clip.y1; y++) {
            const row = (y - (y % n)) * W;
            for (let x = clip.x0, di = y * W + x; x < clip.x1; x++, di++) {
                if (win && covers(win, spans, y * 4, x))
                    continue;
                const p = buf[row + x - (x % n)], pa = p >>> 24;
                if (!pa)
                    continue;
                target[di] = pa === 255 ? (p | 0xff000000) >>> 0 : blend(target[di], p, pa);
                if (mk)
                    mk[di] = mv;
            }
        }
    }
    // Colour math and brightness over the finished main picture.
    finish(k) {
        const px = this.pixels, W = this.width, five = k.bits === 5, top = five ? 31 : 255;
        const m = k.math, mask = this.mathMask, sub = this.subBuf, cover = this.subCover;
        const ch = (v) => (five ? (v & 255) >> 3 : v & 255);
        const out = (v) => (five ? widen5(v) : v);
        for (let y = 0; y < this.height; y++) {
            const br = k.brightness ? k.brightness[y] : 15;
            if (br === 0) {
                px.fill(0xff000000, y * W, y * W + W);
                continue;
            }
            const fixed = m ? m.fixed[y] : 0;
            const cw = k.colorWindow, spans = this.spans ?? EMPTY_SPANS(this.height);
            for (let x = 0, i = y * W; x < W; x++, i++) {
                let doMath = m !== null && mask[i] === 1;
                let c = px[i];
                if (k.clip || k.prevent) {
                    const inside = cw !== null && covers(cw, spans, y * 4, x);
                    const hit = (mode) => mode === 3 || (mode === 1 ? inside : mode === 2 && !inside);
                    if (hit(k.clip))
                        c = 0xff000000;
                    if (doMath && hit(k.prevent))
                        doMath = false;
                }
                if (!doMath && br === 15) {
                    px[i] = c;
                    continue;
                }
                let r = ch(c), g = ch(c >>> 8), b = ch(c >>> 16);
                if (doMath && m) {
                    const fromSub = m.sub && cover[i] === 1;
                    const o = fromSub ? sub[i] : fixed;
                    const half = m.half && !(m.sub && !fromSub);
                    const r2 = ch(o), g2 = ch(o >>> 8), b2 = ch(o >>> 16);
                    if (m.subtract) {
                        r = Math.max(0, r - r2);
                        g = Math.max(0, g - g2);
                        b = Math.max(0, b - b2);
                    }
                    else {
                        r += r2;
                        g += g2;
                        b += b2;
                    }
                    if (half) {
                        r >>= 1;
                        g >>= 1;
                        b >>= 1;
                    }
                    r = Math.min(top, r);
                    g = Math.min(top, g);
                    b = Math.min(top, b);
                }
                if (br < 15) {
                    r = (r * (br + 1)) >> 4;
                    g = (g * (br + 1)) >> 4;
                    b = (b * (br + 1)) >> 4;
                }
                px[i] = (out(r) | (out(g) << 8) | (out(b) << 16) | 0xff000000) >>> 0;
            }
        }
    }
    drawPlain(c) {
        const f = c.frame;
        let lut = c.lut;
        const rows = c.rows, tz = rows ? f.image.transparentZero : false, src = lut ? null : f.image.pixels, idx = lut ? f.image.indices : null, sw = f.image.width, dst = this.target, mk = this.mark, mv = this.markValue, W = this.width, clip = c.clip;
        const x0 = Math.max(c.x, clip.x0), x1 = Math.min(c.x + f.w, clip.x1), y0 = Math.max(c.y, clip.y0), y1 = Math.min(c.y + f.h, clip.y1);
        if (x0 >= x1 || y0 >= y1)
            return;
        const a16 = c.alpha, tint = c.tint, step = c.flipX ? -1 : 1;
        const skip = c.skip, from = c.skipFrom;
        for (let y = y0; y < y1; y++) {
            if (skip && skip[y - from])
                continue;
            if (rows)
                lut = lutFor(colorsAt(rows, y), c.offset, tz, c.limit);
            const ry = y - c.y;
            const sy = f.sy + (c.flipY ? f.h - 1 - ry : ry);
            let si = sy * sw + f.sx + (c.flipX ? f.w - 1 - (x0 - c.x) : x0 - c.x);
            let di = y * W + x0;
            for (let x = x0; x < x1; x++, si += step, di++) {
                let t = lut === null ? src[si] : lut[idx[si]];
                const ta = t >>> 24;
                if (ta === 0)
                    continue;
                if (tint !== undefined)
                    t = tinted(t, tint);
                if (ta === 255 && a16 === 16)
                    dst[di] = t;
                else
                    dst[di] = blend(dst[di], t, ((ta + (ta >> 7)) * a16) >> 4);
                if (mk)
                    mk[di] = mv;
            }
        }
    }
    // Rotation and scale about the frame's centre: each destination pixel is mapped back to
    // the frame (16.16 coordinates, stepped per pixel) and takes the nearest texel.
    drawTransformed(c) {
        const f = c.frame;
        let lut = c.lut;
        const rows = c.rows, tz = rows ? f.image.transparentZero : false, src = lut ? null : f.image.pixels, idx = lut ? f.image.indices : null, sw = f.image.width, dst = this.target, mk = this.mark, mv = this.markValue, W = this.width, clip = c.clip;
        const w = f.w, h = f.h, s = c.scale;
        const cos = fixedCos(c.angle), sin = fixedSin(c.angle);
        const cxF = c.x * 65536 + w * 32768, cyF = c.y * 65536 + h * 32768;
        const box = turnedBox(c);
        const x0 = Math.max(box[0], clip.x0), x1 = Math.min(box[1], clip.x1), y0 = Math.max(box[2], clip.y0), y1 = Math.min(box[3], clip.y1);
        if (x0 >= x1 || y0 >= y1)
            return;
        // Source step per destination pixel (16.16). Products stay below 2^53, so the doubles
        // hold exact integers and every engine computes the same values.
        const dux = Math.trunc((cos * 256) / s), dvx = Math.trunc((-sin * 256) / s);
        const ub = w * 32768, vb = h * 32768, div = 256 * s;
        const a16 = c.alpha, tint = c.tint;
        const rx0 = x0 * 65536 + 32768 - cxF;
        const skip = c.skip, from = c.skipFrom;
        for (let y = y0; y < y1; y++) {
            if (skip && skip[y - from])
                continue;
            if (rows)
                lut = lutFor(colorsAt(rows, y), c.offset, tz, c.limit);
            const ry = y * 65536 + 32768 - cyF;
            let u = Math.trunc((rx0 * cos + ry * sin) / div) + ub, v = Math.trunc((ry * cos - rx0 * sin) / div) + vb;
            let di = y * W + x0;
            for (let x = x0; x < x1; x++, u += dux, v += dvx, di++) {
                const tx = u >> 16, ty = v >> 16;
                if (tx < 0 || ty < 0 || tx >= w || ty >= h)
                    continue;
                const si = (f.sy + (c.flipY ? h - 1 - ty : ty)) * sw + f.sx + (c.flipX ? w - 1 - tx : tx);
                let t = lut === null ? src[si] : lut[idx[si]];
                const ta = t >>> 24;
                if (ta === 0)
                    continue;
                if (tint !== undefined)
                    t = tinted(t, tint);
                if (ta === 255 && a16 === 16)
                    dst[di] = t;
                else
                    dst[di] = blend(dst[di], t, ((ta + (ta >> 7)) * a16) >> 4);
                if (mk)
                    mk[di] = mv;
            }
        }
    }
    // A tilemap without a matrix, row by row: where each row falls in the map, then its spans.
    drawTilemap(c) {
        const { image, size } = c.tileset;
        const clip = c.clip;
        const { width: mw, height: mh } = c.map;
        const pw = mw * size, ph = mh * size;
        const { wrapX, wrapY } = c;
        // Colours per cell palette number, made when first needed (again when the row's colours
        // change, with paletteLines).
        let luts = [], rowColorsNow = c.colors;
        const lutOf = (p) => {
            let l = luts[p];
            if (!l) {
                const run = c.paletteCount
                    ? ((Math.floor(c.offset / c.paletteSize) + p) % c.paletteCount) * c.paletteSize
                    : c.offset + p * c.paletteSize;
                l = luts[p] = lutFor(rowColorsNow, run, image.transparentZero, c.limit);
            }
            return l;
        };
        const { lineX, lineY, rows } = c;
        for (let y = clip.y0; y < clip.y1; y++) {
            if (rows) {
                const now = colorsAt(rows, y);
                if (now !== rowColorsNow) {
                    rowColorsNow = now;
                    luts = [];
                }
            }
            let wy = y + c.scrollY + (lineY ? lineY[y] : 0);
            if (wrapY)
                wy = ((wy % ph) + ph) % ph;
            else if (wy < 0 || wy >= ph)
                continue;
            let x = clip.x0, wx = clip.x0 + c.scrollX + (lineX ? lineX[y] : 0);
            if (wrapX)
                wx = ((wx % pw) + pw) % pw;
            else if (wx < 0) {
                x -= wx; // the map starts to the right of the clip's left edge
                wx = 0;
            }
            this.tileRow(c, lutOf, y, Math.floor(wy / size) * mw, wy % size, x, wx);
        }
    }
    // Row y of a tilemap, one span per tile from picture x and map x `fromWx` up to the clip's
    // right edge or the map's. row: the first cell of the map row; ty: the texel row in its
    // tiles. lutOf gives the colours of a cell palette number (indexed tilesets).
    tileRow(c, lutOf, y, row, ty, fromX, fromWx) {
        const { size, columns, count } = c.tileset;
        const indexed = c.colors !== null, W = this.width, x1 = c.clip.x1;
        const { tiles, attrs } = c.map;
        const pw = c.map.width * size;
        const { wrapX, cells } = c;
        let x = fromX, wx = fromWx;
        while (x < x1 && wx < pw) {
            const tx = wx % size, run = Math.min(size - tx, x1 - x);
            const cell = row + Math.floor(wx / size), id = tiles[cell], a = attrs[cell];
            if (id &&
                id <= count &&
                !(cells === 1 && a & TILE_FRONT) &&
                !(cells === 2 && !(a & TILE_FRONT))) {
                const t = id - 1, sx = (t % columns) * size + (a & TILE_FLIP_X ? size - 1 - tx : tx), sy = Math.floor(t / columns) * size + (a & TILE_FLIP_Y ? size - 1 - ty : ty);
                const lut = indexed ? lutOf(a & TILE_PALETTE) : null;
                this.tileSpan(c, lut, a, sx, sy, y * W + x, run);
            }
            x += run;
            wx += run;
            if (wx >= pw && wrapX)
                wx -= pw;
        }
    }
    // One tile's texels along a span: run pixels from picture index `at`, starting at texel
    // (sx, sy) of the tileset image and going left when the cell is flipped across. a: the
    // cell's attributes; lut: the cell's colours for an indexed tileset, else null.
    tileSpan(c, lut, a, sx, sy, at, run) {
        const { image, opaque } = c.tileset;
        const indexed = c.colors !== null;
        const src = indexed ? null : image.pixels, idx = indexed ? image.indices : null, sw = image.width, dst = this.target, mk = this.mark, mv = this.markValue;
        let di = at;
        if (!indexed && !(a & TILE_FLIP_X)) {
            let si = sy * sw + sx;
            if (opaque) {
                if (mk)
                    mk.fill(mv, di, di + run);
                for (let k = 0; k < run; k++)
                    dst[di++] = src[si++];
            }
            else
                for (let k = 0; k < run; k++, si++, di++) {
                    const p = src[si], pa = p >>> 24;
                    if (pa) {
                        dst[di] = pa === 255 ? p : blend(dst[di], p, pa + (pa >> 7));
                        if (mk)
                            mk[di] = mv;
                    }
                }
        }
        else {
            // Flipped across, or indexed: one texel at a time.
            const flip = (a & TILE_FLIP_X) !== 0;
            let si = sy * sw + sx;
            const step = flip ? -1 : 1;
            for (let k = 0; k < run; k++, si += step, di++) {
                const p = lut === null ? src[si] : lut[idx[si]], pa = p >>> 24;
                if (pa) {
                    dst[di] = pa === 255 ? p : blend(dst[di], p, pa + (pa >> 7));
                    if (mk)
                        mk[di] = mv;
                }
            }
        }
    }
    // A tilemap through its matrix: one texel per picture pixel.
    drawAffine(c) {
        const m = c.affine;
        const { image, size, columns, count } = c.tileset;
        const indexed = c.colors !== null;
        const src = indexed ? null : image.pixels, idx = indexed ? image.indices : null, sw = image.width, dst = this.target, mk = this.mark, mv = this.markValue, W = this.width, clip = c.clip;
        const { width: mw, height: mh, tiles, attrs } = c.map;
        const pw = mw * size, ph = mh * size;
        const { lineX, lineY, rows, cells, affineRows } = c;
        let luts = [], rowColorsNow = c.colors;
        const tz = indexed && image.transparentZero;
        const lutOf = (p) => (luts[p] ?? (luts[p] = lutFor(rowColorsNow, c.paletteCount
            ? ((Math.floor(c.offset / c.paletteSize) + p) % c.paletteCount) * c.paletteSize
            : c.offset + p * c.paletteSize, tz, c.limit)));
        const q = (v) => Math.floor(v / 64) * 64;
        for (let y = clip.y0; y < clip.y1; y++) {
            if (rows) {
                const now = colorsAt(rows, y);
                if (now !== rowColorsNow) {
                    rowColorsNow = now;
                    luts = [];
                }
            }
            const A = affineRows ? affineRows[y * 4] : m.a, B = affineRows ? affineRows[y * 4 + 1] : m.b, C = affineRows ? affineRows[y * 4 + 2] : m.c, D = affineRows ? affineRows[y * 4 + 3] : m.d;
            const hx = c.scrollX + (lineX ? lineX[y] : 0) - m.cx, vy = c.scrollY + (lineY ? lineY[y] : 0) - m.cy;
            const sy = m.flipY ? m.flipHeight - 1 - y : y;
            const baseX = q(A * hx) + q(B * vy) + q(B * sy) + m.cx * 256, baseY = q(C * hx) + q(D * vy) + q(D * sy) + m.cy * 256;
            for (let x = clip.x0; x < clip.x1; x++) {
                const sx = m.flipX ? W - 1 - x : x;
                let px = Math.floor((baseX + A * sx) / 256), py = Math.floor((baseY + C * sx) / 256);
                let id, a = 0;
                if (px < 0 || py < 0 || px >= pw || py >= ph) {
                    if (m.outside === 0)
                        continue;
                    if (m.outside > 0) {
                        id = m.outside;
                        px = ((px % size) + size) % size;
                        py = ((py % size) + size) % size;
                    }
                    else {
                        px = ((px % pw) + pw) % pw;
                        py = ((py % ph) + ph) % ph;
                        const cell = Math.floor(py / size) * mw + Math.floor(px / size);
                        id = tiles[cell];
                        a = attrs[cell];
                    }
                }
                else {
                    const cell = Math.floor(py / size) * mw + Math.floor(px / size);
                    id = tiles[cell];
                    a = attrs[cell];
                }
                if (!id || id > count)
                    continue;
                if ((cells === 1 && a & TILE_FRONT) || (cells === 2 && !(a & TILE_FRONT)))
                    continue;
                let lx = px % size, ly = py % size;
                if (a & TILE_FLIP_X)
                    lx = size - 1 - lx;
                if (a & TILE_FLIP_Y)
                    ly = size - 1 - ly;
                const t = id - 1;
                const si = (Math.floor(t / columns) * size + ly) * sw + (t % columns) * size + lx;
                const p = indexed ? lutOf(a & TILE_PALETTE)[idx[si]] : src[si], pa = p >>> 24;
                const di = y * W + x;
                if (pa) {
                    dst[di] = pa === 255 ? p : blend(dst[di], p, pa + (pa >> 7));
                    if (mk)
                        mk[di] = mv;
                }
            }
        }
    }
    drawRect(c) {
        const clip = c.clip, dst = this.target, mk = this.mark, mv = this.markValue, W = this.width;
        const x0 = Math.max(c.x, clip.x0), x1 = Math.min(c.x + c.w, clip.x1), y0 = Math.max(c.y, clip.y0), y1 = Math.min(c.y + c.h, clip.y1);
        if (x0 >= x1 || y0 >= y1 || c.alpha === 0)
            return;
        const solid = (c.color | 0xff000000) >>> 0, a = c.alpha * 16;
        for (let y = y0; y < y1; y++) {
            if (a === 256)
                dst.fill(solid, y * W + x0, y * W + x1);
            else
                for (let di = y * W + x0, e = y * W + x1; di < e; di++)
                    dst[di] = blend(dst[di], solid, a);
            if (mk)
                mk.fill(mv, y * W + x0, y * W + x1);
        }
    }
    // Bresenham: integer steps, both ends included.
    drawLine(c) {
        if (c.alpha === 0)
            return;
        const clip = c.clip, dst = this.target, mk = this.mark, mv = this.markValue, W = this.width;
        const solid = (c.color | 0xff000000) >>> 0, a = c.alpha * 16;
        linePoints(c.x0, c.y0, c.x1, c.y1, (x, y) => {
            if (x >= clip.x0 && x < clip.x1 && y >= clip.y0 && y < clip.y1) {
                const di = y * W + x;
                dst[di] = a === 256 ? solid : blend(dst[di], solid, a);
                if (mk)
                    mk[di] = mv;
            }
        });
    }
    constructor(width, height) {
        this.width = width;
        this.height = height;
        this.mark = null;
        this.markValue = 0;
        this.mathMask = null;
        this.subBuf = null;
        this.subCover = null;
        this.mosaicBuf = null;
        // The frame's window spans (StageFrame.windows).
        this.spans = null;
        this.pixels = new Uint32Array(width * height).fill(0xff000000);
        this.bytes = new Uint8ClampedArray(this.pixels.buffer);
        this.target = this.pixels;
    }
    // Draws a frame of this size into `pixels`: background, the commands in order, the sub
    // screen and colour math. The palette rule is not applied (Stage does it).
    render(f) {
        if (f.width !== this.width || f.height !== this.height)
            throw new RangeError(`the frame is ${f.width}x${f.height}, the renderer ${this.width}x${this.height}`);
        const W = this.width, N = W * this.height;
        if (f.backgroundLines)
            for (let y = 0; y < this.height; y++)
                this.pixels.fill(f.backgroundLines[y], y * W, y * W + W);
        else
            this.pixels.fill(f.background);
        const k = f.composite;
        this.spans = f.windows;
        this.target = this.pixels;
        this.mark = null;
        if (k?.math) {
            this.mathMask ?? (this.mathMask = new Uint8Array(N));
            this.mathMask.fill(k.math.background ? 1 : 0);
            this.mark = this.mathMask;
        }
        for (const c of f.commands) {
            if (c.clip.x0 >= c.clip.x1 || c.clip.y0 >= c.clip.y1 || c.screen === 1)
                continue;
            this.markValue = c.math ? 1 : 0;
            this.draw(c);
        }
        if (k?.math?.sub) {
            this.subBuf ?? (this.subBuf = new Uint32Array(N));
            this.subCover ?? (this.subCover = new Uint8Array(N));
            this.subBuf.fill(0xff000000);
            this.subCover.fill(0);
            this.target = this.subBuf;
            this.mark = this.subCover;
            this.markValue = 1;
            for (const c of f.commands)
                if (c.screen !== 0 && c.clip.x0 < c.clip.x1 && c.clip.y0 < c.clip.y1)
                    this.draw(c);
        }
        this.target = this.pixels;
        this.mark = null;
        if (k)
            this.finish(k);
        return this.pixels;
    }
}
export { SoftwareRenderer, colorsAt, linePoints };
