import { directTexture } from './PolyRaster.js';
import { VRAM_HEIGHT, VRAM_WIDTH } from './VramLayout.js';
const isInt = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
const nextPow2 = (n) => (n <= 1 ? 1 : 1 << (32 - Math.clz32(n - 1)));
const log2 = (n) => 31 - Math.clz32(n);
// Throws unless the image's size matches its data and it lies inside video memory.
function checkImage(img) {
    const { x, y, w, h, data } = img;
    if (!isInt(x, 0, VRAM_WIDTH - 1) || !isInt(y, 0, VRAM_HEIGHT - 1))
        throw new RangeError(`vram image at ${x},${y}: outside video memory`);
    if (!isInt(w, 1, VRAM_WIDTH - x) || !isInt(h, 1, VRAM_HEIGHT - y))
        throw new RangeError(`vram image ${w}x${h} at ${x},${y}: outside video memory`);
    if (data.length !== w * h)
        throw new RangeError(`vram image ${w}x${h}: ${data.length} units`);
}
// The unit at (x, y) in video memory, which the image must hold.
function unitAt(img, x, y) {
    const ix = x - img.x, iy = y - img.y;
    if (ix < 0 || iy < 0 || ix >= img.w || iy >= img.h)
        throw new RangeError(`vram unit ${x},${y}: not in the ${img.w}x${img.h} image at ${img.x},${img.y}`);
    return img.data[iy * img.w + ix];
}
function clutPosition(word) {
    if (!isInt(word, 0, 0xffff))
        throw new RangeError(`clut word ${word}: 0..0xffff`);
    return { x: (word & 63) * 16, y: (word >> 6) & 511 };
}
function clutWord(x, y) {
    if (!isInt(x, 0, VRAM_WIDTH - 16) || x % 16 || !isInt(y, 0, VRAM_HEIGHT - 1))
        throw new RangeError(`clut at ${x},${y}: x a multiple of 16 up to 1008, y 0..511`);
    return (x >> 4) | (y << 6);
}
function clutFromVram(img, word, depth) {
    checkImage(img);
    if (depth !== 4 && depth !== 8)
        throw new RangeError(`clut depth ${String(depth)}: 4 or 8`);
    const { x, y } = clutPosition(word), out = new Uint16Array(depth === 4 ? 16 : 256);
    for (let i = 0; i < out.length; i++)
        out[i] = unitAt(img, x + i, y);
    return out;
}
// Throws unless the options name a rectangle and, for 4 or 8 bits, a table of the size.
function checkTextureOptions(o) {
    const { u = 0, v = 0, w, h, depth, clut } = o;
    if (depth !== 4 && depth !== 8 && depth !== 15)
        throw new RangeError(`texture depth ${String(depth)}: 4, 8 or 15`);
    if (![u, v].every((n) => isInt(n, 0, 4095)) || !isInt(w, 1, 1024) || !isInt(h, 1, 512))
        throw new RangeError(`texture ${w}x${h} at ${u},${v}: whole texels, at most 1024x512`);
    if (depth !== 15 && clut?.length !== (depth === 4 ? 16 : 256))
        throw new RangeError(`texture depth ${depth}: needs a clut of ${depth === 4 ? 16 : 256}`);
}
function textureFromVram(img, o) {
    checkImage(img);
    checkTextureOptions(o);
    const { x, y, u = 0, v = 0, w, h, depth } = o, tw = nextPow2(w), th = nextPow2(h), per = depth === 4 ? 4 : depth === 8 ? 2 : 1, bits = 16 / per, mask = depth === 15 ? 0xffff : (1 << bits) - 1, texels = depth === 15 ? new Uint16Array(tw * th) : new Uint8Array(tw * th);
    for (let r = 0; r < h; r++)
        for (let c = 0; c < w; c++) {
            const tu = u + c;
            texels[r * tw + c] =
                (unitAt(img, x + Math.trunc(tu / per), y + v + r) >> ((tu % per) * bits)) & mask;
        }
    if (depth === 15)
        return directTexture(tw, th, texels);
    return { w: tw, h: th, shift: log2(tw), ox: 0, oy: 0, depth, texels, clut: o.clut };
}
// A block of a TIM file at byte o: its length (header included), corner, size and units.
function timBlock(dv, o, what) {
    if (o + 12 > dv.byteLength)
        throw new RangeError(`tim: the ${what} block is cut short`);
    const len = dv.getUint32(o, true), img = {
        x: dv.getUint16(o + 4, true),
        y: dv.getUint16(o + 6, true),
        w: dv.getUint16(o + 8, true),
        h: dv.getUint16(o + 10, true),
        data: new Uint16Array(0),
    };
    const units = img.w * img.h;
    if (len < 12 + units * 2 || o + 12 + units * 2 > dv.byteLength)
        throw new RangeError(`tim: the ${what} block is cut short`);
    img.data = new Uint16Array(units);
    for (let i = 0; i < units; i++)
        img.data[i] = dv.getUint16(o + 12 + i * 2, true);
    checkImage(img);
    return { img, end: o + len };
}
function readTim(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length < 8 || dv.getUint32(0, true) !== 0x10)
        throw new RangeError('tim: not a TIM file');
    const flags = dv.getUint32(4, true), mode = flags & 7, depth = [4, 8, 15][mode];
    if (depth === undefined)
        throw new RangeError(`tim: pixel mode ${mode} (24-bit or mixed) is not a texture`);
    let o = 8, clut = null;
    if (flags & 8)
        ({ img: clut, end: o } = timBlock(dv, o, 'color table'));
    if (depth !== 15 && !clut)
        throw new RangeError(`tim: ${depth}-bit image without a color table`);
    const { img: image } = timBlock(dv, o, 'image');
    return { depth, image, clut: depth === 15 ? null : clut };
}
function timTexture(tim, palette = 0) {
    const { depth, image, clut } = tim, per = depth === 4 ? 4 : depth === 8 ? 2 : 1, n = depth === 4 ? 16 : 256, o = { x: image.x, y: image.y, w: image.w * per, h: image.h, depth };
    if (depth === 15 || !clut)
        return textureFromVram(image, o);
    const count = Math.floor(clut.data.length / n);
    if (!isInt(palette, 0, count - 1))
        throw new RangeError(`tim palette ${palette}: the file has ${count}`);
    return textureFromVram(image, { ...o, clut: clut.data.slice(palette * n, palette * n + n) });
}
export { readTim, timTexture, clutPosition, clutWord, clutFromVram, textureFromVram, };
