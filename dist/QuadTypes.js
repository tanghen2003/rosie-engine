const COORD_MAX = 8191;
const CALCS = ['replace', 'half', 'blend', 'shadow'];
// The palette code of color `first` of the color memory, with a sprite priority and mix
// (0..3, see PlaneUnit.setSprites). For a bank texture `first` is a multiple of its colors.
function paletteCode(first, o = {}) {
    const { priority = 0, mix = 0 } = o;
    if (!Number.isInteger(first) || first < 0 || first > 2047)
        throw new RangeError(`palette code ${first}`);
    for (const v of [priority, mix])
        if (!Number.isInteger(v) || v < 0 || v > 3)
            throw new RangeError(`palette code select ${v}`);
    return (priority << 13) | (mix << 11) | first;
}
function checkTexture(tex, o) {
    const { w, h, texels } = tex;
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || texels.length !== w * h)
        throw new RangeError(`quad texture ${w}x${h} with ${texels.length} texels`);
    if ('table' in tex && tex.table.length !== 16)
        throw new RangeError(`quad table of ${tex.table.length} colors`);
    const bank = o.bank ?? 0;
    const colors = 'colors' in tex ? tex.colors : 1;
    if (!Number.isInteger(bank) || bank < 0 || bank > 0x7fff || bank % colors)
        throw new RangeError(`quad bank ${bank} for ${colors} colors`);
}
function checkPoints(points, count) {
    if (points.length !== count)
        throw new RangeError(`quad: ${points.length} corners`);
    for (const { x, y } of points)
        if (!Number.isInteger(x) || !Number.isInteger(y) || Math.max(x, -x, y, -y) > COORD_MAX)
            throw new RangeError(`quad corner ${x},${y}`);
}
function checkDraw(o) {
    if (o.calc !== undefined && !CALCS.includes(o.calc))
        throw new RangeError(`quad calc ${String(o.calc)}`);
    if (!o.gouraud)
        return;
    if (o.calc === 'shadow')
        throw new RangeError('quad shadow has no gouraud');
    for (const c of o.gouraud)
        for (const v of c)
            if (!Number.isInteger(v) || v < 0 || v > 31)
                throw new RangeError(`quad shade ${v}`);
}
// Whether a box of pixels (edges included) is all where `fb` may draw.
function inView(fb, x0, y0, x1, y1) {
    if (x0 < fb.cx0 || x1 >= fb.cx1 || y0 < fb.cy0 || y1 >= fb.cy1)
        return false;
    const o = fb.hole;
    return !o || x1 < o.x0 || x0 >= o.x1 || y1 < o.y0 || y0 >= o.y1;
}
export { paletteCode, checkTexture, checkPoints, checkDraw, inView, };
