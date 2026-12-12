// The frame a Stage hands to a backend (Stage.frame()): the contract between the Stage,
// which takes the drawing calls and applies the style rules, and whatever draws the
// picture (SoftwareRenderer, StageGl, or another backend). See StageFrame below.
import { fixedCos, fixedSin } from '@rosie-engine/core';
import { checkInt, TILE_FRONT } from './Image2d.js';
const STAGE_MAX_WIDTH = 1280;
const STAGE_MAX_HEIGHT = 720;
// Whether a window covers column x on the row whose spans start at b.
function covers(w, spans, b, x) {
    const in1 = x >= spans[b] && x <= spans[b + 1], in2 = x >= spans[b + 2] && x <= spans[b + 3];
    const v1 = w.w1 === 2 ? !in1 : in1, v2 = w.w2 === 2 ? !in2 : in2;
    if (!w.w2)
        return v1;
    if (!w.w1)
        return v2;
    return w.logic === 0
        ? v1 || v2
        : w.logic === 1
            ? v1 && v2
            : w.logic === 2
                ? v1 !== v2
                : v1 === v2;
}
const emptySpans = new Map();
function EMPTY_SPANS(h) {
    let s = emptySpans.get(h);
    if (!s) {
        s = new Int32Array(h * 4);
        for (let i = 0; i < s.length; i += 2)
            s[i] = 1; // left 1, right 0: empty
        emptySpans.set(h, s);
    }
    return s;
}
// Palette colour changes by picture row: each sets one palette entry from its line to the
// bottom of the picture, in order. Made once (or each frame, from the game's state) with
// paletteLines([...]), given to the commands it should colour.
class PaletteLines {
    constructor(changes) {
        this.changes = changes
            .map((c, i) => ({
            line: checkInt(c.line, `palette line ${i}`, 0, STAGE_MAX_HEIGHT - 1),
            index: checkInt(c.index, `palette line ${i} index`, 0, 255),
            color: checkInt(c.color, `palette line ${i} color`, 0, 0xffffffff),
            i,
        }))
            .sort((a, b) => a.line - b.line || a.i - b.i)
            .map(({ line, index, color }) => ({ line, index, color }));
    }
}
const paletteLines = (changes) => new PaletteLines(changes);
// Each channel of t scaled by the tint's (255 = unchanged); t's alpha is kept.
function tinted(t, tint) {
    const r = ((t & 255) * ((tint & 255) + 1)) >>> 8, g = (((t >>> 8) & 255) * (((tint >>> 8) & 255) + 1)) >>> 8, b = (((t >>> 16) & 255) * (((tint >>> 16) & 255) + 1)) >>> 8;
    return (r | (g << 8) | (b << 16) | (t & 0xff000000)) >>> 0;
}
// The colour for each of the 256 indices of indexed art drawn with `colors` from `offset`
// on: index k shows colours[offset + k] (wrapping at 256), past `limit` k wraps to k mod
// limit, and with transparentZero index 0 is transparent. Shared while the colours last.
const lutCache = new WeakMap();
function lutFor(colors, offset, transparentZero, limit) {
    let byKey = lutCache.get(colors);
    if (!byKey)
        lutCache.set(colors, (byKey = new Map()));
    const key = (offset * 512 + limit) * 2 + (transparentZero ? 1 : 0);
    let lut = byKey.get(key);
    if (!lut) {
        lut = new Uint32Array(256);
        for (let k = 0; k < 256; k++) {
            const j = k % limit;
            lut[k] = j === 0 && transparentZero ? 0 : colors[(offset + j) & 255];
        }
        byKey.set(key, lut);
    }
    return lut;
}
// Picture box [x0, x1, y0, y1) holding a turned or scaled image: half extents rounded up,
// plus one, about the frame's centre.
function turnedBox(c) {
    const w = c.frame.w, h = c.frame.h, s = c.scale;
    const acos = Math.abs(fixedCos(c.angle)), asin = Math.abs(fixedSin(c.angle));
    const ex = Math.ceil(((acos * w + asin * h) * s) / 33554432) + 1, ey = Math.ceil(((asin * w + acos * h) * s) / 33554432) + 1;
    const cx = Math.floor((c.x * 65536 + w * 32768) / 65536), cy = Math.floor((c.y * 65536 + h * 32768) / 65536);
    return [cx - ex, cx + ex + 1, cy - ey, cy + ey + 1];
}
const color = (v) => checkInt(v, 'color', 0, 0xffffffff);
// The cells a tilemap command (not affine) shows, exactly: row by row inside its clip, one
// call per run of columns that shows one cell. (cx, cy) is the cell's place in the scrolled
// plane before wrapping, so callers can fold it into a plane of their own size; `cell` is
// its index in the map after wrapping, or -1 where the command shows nothing (outside the
// map, or a cell its frontLayer half leaves out); `x` is the run's first column on row y.
function visibleCells(c, visit) {
    const clip = c.clip, size = c.tileset.size;
    if (c.affine || clip.x0 >= clip.x1 || clip.y0 >= clip.y1)
        return;
    const { width: mw, height: mh, attrs } = c.map;
    const mod = (v, m) => ((v % m) + m) % m;
    for (let y = clip.y0; y < clip.y1; y++) {
        const sx = c.scrollX + (c.lineX ? c.lineX[y] : 0), sy = c.scrollY + (c.lineY ? c.lineY[y] : 0);
        const cy = Math.floor((sy + y) / size), my = c.wrapY ? mod(cy, mh) : cy;
        for (let x = clip.x0; x < clip.x1;) {
            const wx = sx + x, cx = Math.floor(wx / size), mx = c.wrapX ? mod(cx, mw) : cx;
            let cell = mx >= 0 && my >= 0 && mx < mw && my < mh ? my * mw + mx : -1;
            if (cell >= 0 && c.cells) {
                const front = (attrs[cell] & TILE_FRONT) !== 0;
                if (front !== (c.cells === 2))
                    cell = -1;
            }
            visit(cell, cx, cy, x, y);
            x += size - mod(wx, size);
        }
    }
}
export { visibleCells, STAGE_MAX_WIDTH, STAGE_MAX_HEIGHT, covers, emptySpans, EMPTY_SPANS, PaletteLines, paletteLines, tinted, lutCache, lutFor, turnedBox, color, };
