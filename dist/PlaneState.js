// A copy with number arrays in place of typed ones.
function plain(v) {
    if (typeof v !== 'object' || v === null)
        return v;
    if (Array.isArray(v))
        return v.map(plain);
    if (ArrayBuffer.isView(v))
        return Array.from(v);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
}
function namePlane(o, book) {
    const { map, cells, ...rest } = o;
    const { width, height, size, chars } = map;
    return {
        ...plain(rest),
        map: { width, height, size, chars: book.add(chars) },
        cells: { colors: cells.colors, pixels: book.add(cells.pixels) },
    };
}
function findPlane(n, book) {
    const { map, cells, ...rest } = n;
    const chars = book.get(map.chars), pixels = book.get(cells.pixels);
    if (!(chars instanceof Uint32Array) || pixels instanceof Uint32Array)
        throw new RangeError('quad snapshot plane arrays');
    return { ...rest, map: { ...map, chars }, cells: { ...cells, pixels } };
}
// The arrays a list of planes reads.
function planeArrays(planes) {
    return planes.flatMap((o) => (o ? [o.map.chars, o.cells.pixels] : []));
}
export { plain, namePlane, findPlane, planeArrays };
