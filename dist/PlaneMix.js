// The last step of a picture row: the front layer's color mixed with what is behind it or
// with the line color, then a color offset added. Colors are RGBA words, kept signed (which
// JavaScript engines read faster); opaque ones are negative and 0 is transparent.
import { whole } from './PlaneTypes.js';
// A BGR555 color as opaque RGBA, each channel widened to 8 bits.
function rgba15(c) {
    const r = c & 31, g = (c >> 5) & 31, b = (c >> 10) & 31;
    return (0xff000000 |
        (((b << 3) | (b >> 2)) << 16) |
        (((g << 3) | (g >> 2)) << 8) |
        ((r << 3) | (r >> 2)));
}
// 31 - mix parts of `top` and mix + 1 parts of `below`, of 32, rounded down.
function mixed(top, below, mix) {
    const p = 31 - mix, q = mix + 1;
    const rb = ((top & 0xff00ff) * p + (below & 0xff00ff) * q) >>> 5, g = ((top & 0xff00) * p + (below & 0xff00) * q) >>> 5;
    return 0xff000000 | (rb & 0xff00ff) | (g & 0xff00);
}
const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
// The two colors added, stopping at 255.
function added(top, below) {
    return pack((top & 255) + (below & 255), ((top >> 8) & 255) + ((below >> 8) & 255), ((top >> 16) & 255) + ((below >> 16) & 255));
}
const pack = (r, g, b) => 0xff000000 | (clamp(b) << 16) | (clamp(g) << 8) | clamp(r);
const moved = (c, o) => pack((c & 255) + o[0], ((c >> 8) & 255) + o[1], ((c >> 16) & 255) + o[2]);
// A picture row being put together: the front color and the one behind it, which layer the
// front one came from, and where that layer is not mixed.
class PlaneRow {
    constructor(width) {
        this.top = new Int32Array(width);
        this.below = new Int32Array(width);
        this.who = new Uint8Array(width);
        this.keep = new Uint8Array(width);
    }
    // Starts a row with the back color everywhere. `plain` rows only use cover().
    clear(back, plain) {
        this.top.fill(back);
        if (plain)
            return;
        this.below.fill(back);
        this.who.fill(0);
        this.keep.fill(0);
    }
    // Puts a layer's row in front: `hide` and `keep` mark pixels where it is hidden and not
    // mixed, or are null.
    stack(src, id, hide, keep) {
        const { top, below, who } = this;
        for (let x = 0; x < src.length; x++) {
            const c = src[x];
            if (!c || (hide && hide[x]))
                continue;
            below[x] = top[x];
            top[x] = c;
            who[x] = id;
            this.keep[x] = keep ? keep[x] : 0;
        }
    }
    // The same for a row nothing is mixed or offset in: only the front colors are kept.
    cover(src, hide) {
        const { top } = this;
        if (hide) {
            for (let x = 0; x < src.length; x++)
                if (src[x] && !hide[x])
                    top[x] = src[x];
        }
        else
            for (let x = 0; x < src.length; x++) {
                // A color's top bit is set, so c >> 31 keeps or clears what was there.
                const c = src[x];
                top[x] = c | (top[x] & ~(c >> 31));
            }
    }
    // Mixes and offsets the row's front colors where their layers ask for it.
    finish(how, line, add) {
        const { top, below, who, keep } = this;
        for (let x = 0; x < top.length; x++) {
            const f = how[who[x]];
            let c = top[x];
            if (f.mix >= 0 && !keep[x]) {
                const b = f.lineColor ? line : below[x];
                c = add ? added(c, b) : mixed(c, b, f.mix);
            }
            top[x] = f.offset ? moved(c, f.offset) : c;
        }
    }
}
// rgba15 of every color, made on first use.
let table = null;
const rgbaTable = () => (table ?? (table = Int32Array.from({ length: 32768 }, (_, c) => rgba15(c))));
function checkOffset(o) {
    if (o.length !== 3)
        throw new RangeError(`plane offset of ${o.length} channels`);
    for (const v of o)
        whole(v, 'offset', -256, 255);
}
// The color of row y, of one for all rows or one each.
const colorAt = (c, y) => rgba15(typeof c === 'number' ? c : c[y]);
export { PlaneRow, checkOffset, colorAt, rgba15, rgbaTable };
