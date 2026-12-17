const EMPTY = { left: 1, right: 0 };
// The window's span on row y.
function spanAt(w, y) {
    if (!w)
        return EMPTY;
    if ('lines' in w)
        return w.lines[y] ?? EMPTY;
    return y >= (w.top ?? 0) && y <= (w.bottom ?? Infinity) ? w : EMPTY;
}
function checkWindow(w, height) {
    const spans = 'lines' in w ? Array.from(w.lines) : [w];
    if ('lines' in w && spans.length !== height)
        throw new RangeError(`plane window: ${spans.length} rows of ${height}`);
    for (const { left, right } of spans)
        if (!Number.isInteger(left) || !Number.isInteger(right))
            throw new RangeError(`plane window ${left}..${right}`);
}
function checkWindowUse(u) {
    for (const v of [u?.w0, u?.w1])
        if (v !== undefined && v !== 'inside' && v !== 'outside')
            throw new RangeError(`plane window use ${String(v)}`);
    if (u?.logic !== undefined && u.logic !== 'or' && u.logic !== 'and')
        throw new RangeError(`plane window logic ${String(u.logic)}`);
}
// Marks with 1 the pixels of a row that `use` covers, given the two windows' spans there.
function coverLine(use, w0, w1, out) {
    const { w0: a, w1: b } = use, and = use.logic === 'and' && a !== undefined && b !== undefined;
    for (let x = 0; x < out.length; x++) {
        const p = a !== undefined && (x >= w0.left && x <= w0.right) === (a === 'inside');
        const q = b !== undefined && (x >= w1.left && x <= w1.right) === (b === 'inside');
        out[x] = (and ? p && q : p || q) ? 1 : 0;
    }
}
export { spanAt, checkWindow, checkWindowUse, coverLine };
