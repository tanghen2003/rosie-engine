// A PNG decoder in plain TypeScript (with its own inflate), for build tools and tests.
//
// Browsers decode PNGs with colour management and premultiplied alpha, which can change
// pixel values between browsers. This decoder does neither: the bytes of the file become
// the pixels, identically in Node and every browser. Gamma, ICC profiles and text chunks
// are ignored.
//
// Supported: every colour type (grey, RGB, palette, grey + alpha, RGBA) at every bit depth
// PNG allows (1, 2, 4, 8, 16; 16-bit samples keep their high byte), tRNS transparency,
// several IDAT chunks. Not supported: interlaced (Adam7) images. CRCs and the zlib checksum
// are checked. Images up to 4096x4096 (Image2d's limit).
import { Image2d, IMAGE_MAX_SIZE } from './Image2d.js';
const LENGTH_BASE = [
    3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
    163, 195, 227, 258,
];
const LENGTH_EXTRA = [
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];
const DIST_BASE = [
    1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
    3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA = [
    0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
function corrupt(why) {
    throw new Error(`PNG: corrupt data (${why})`);
}
// Canonical Huffman code from code lengths. An incomplete code is allowed (as zlib does for
// a single distance code); an over-subscribed one is not.
function huffman(lengths, n) {
    const count = new Uint16Array(16);
    for (let i = 0; i < n; i++)
        count[lengths[i]]++;
    count[0] = 0;
    let left = 1;
    for (let len = 1; len < 16; len++) {
        left = left * 2 - count[len];
        if (left < 0)
            corrupt('over-subscribed Huffman code');
    }
    const offs = new Uint16Array(16);
    for (let len = 1; len < 15; len++)
        offs[len + 1] = offs[len] + count[len];
    const symbol = new Uint16Array(n);
    for (let i = 0; i < n; i++)
        if (lengths[i])
            symbol[offs[lengths[i]]++] = i;
    return { count, symbol };
}
class Inflater {
    constructor(data, start, expected) {
        this.data = data;
        this.bitBuf = 0;
        this.bitCount = 0;
        this.length = 0;
        this.pos = start;
        this.out = new Uint8Array(Math.max(expected, 1024));
    }
    bits(n) {
        let v = this.bitBuf;
        while (this.bitCount < n) {
            if (this.pos >= this.data.length)
                corrupt('compressed data ends early');
            v |= this.data[this.pos++] << this.bitCount;
            this.bitCount += 8;
        }
        this.bitBuf = v >>> n;
        this.bitCount -= n;
        return v & ((1 << n) - 1);
    }
    decode(h) {
        let code = 0, first = 0, index = 0;
        for (let len = 1; len < 16; len++) {
            code |= this.bits(1);
            const count = h.count[len];
            if (code - count < first)
                return h.symbol[index + (code - first)];
            index += count;
            first = (first + count) << 1;
            code <<= 1;
        }
        return corrupt('bad Huffman code');
    }
    put(b) {
        if (this.length === this.out.length) {
            const bigger = new Uint8Array(this.out.length * 2);
            bigger.set(this.out);
            this.out = bigger;
        }
        this.out[this.length++] = b;
    }
    stored() {
        this.bitBuf = 0;
        this.bitCount = 0;
        const d = this.data;
        if (this.pos + 4 > d.length)
            corrupt('stored block header');
        const len = d[this.pos] | (d[this.pos + 1] << 8);
        const nlen = d[this.pos + 2] | (d[this.pos + 3] << 8);
        if (len !== (~nlen & 0xffff))
            corrupt('stored block length');
        this.pos += 4;
        if (this.pos + len > d.length)
            corrupt('stored block ends early');
        for (let i = 0; i < len; i++)
            this.put(d[this.pos++]);
    }
    codes(lit, dist) {
        for (;;) {
            let sym = this.decode(lit);
            if (sym < 256)
                this.put(sym);
            else if (sym === 256)
                return;
            else {
                sym -= 257;
                if (sym >= 29)
                    corrupt('bad length code');
                const len = LENGTH_BASE[sym] + this.bits(LENGTH_EXTRA[sym]);
                const ds = this.decode(dist);
                if (ds >= 30)
                    corrupt('bad distance code');
                const d = DIST_BASE[ds] + this.bits(DIST_EXTRA[ds]);
                if (d > this.length)
                    corrupt('distance too far back');
                for (let i = 0; i < len; i++)
                    this.put(this.out[this.length - d]);
            }
        }
    }
    fixed() {
        if (!Inflater.fixedTables) {
            const l = new Uint8Array(288);
            l.fill(8, 0, 144);
            l.fill(9, 144, 256);
            l.fill(7, 256, 280);
            l.fill(8, 280, 288);
            Inflater.fixedTables = [huffman(l, 288), huffman(new Uint8Array(30).fill(5), 30)];
        }
        this.codes(...Inflater.fixedTables);
    }
    dynamic() {
        const nlen = this.bits(5) + 257, ndist = this.bits(5) + 1, ncode = this.bits(4) + 4;
        if (nlen > 286 || ndist > 30)
            corrupt('bad code counts');
        const lengths = new Uint8Array(320);
        for (let i = 0; i < ncode; i++)
            lengths[CODE_LENGTH_ORDER[i]] = this.bits(3);
        const lencode = huffman(lengths, 19);
        const all = new Uint8Array(nlen + ndist);
        let i = 0;
        while (i < nlen + ndist) {
            const sym = this.decode(lencode);
            if (sym < 16)
                all[i++] = sym;
            else {
                let len = 0, rep;
                if (sym === 16) {
                    if (i === 0)
                        corrupt('repeat with no previous length');
                    len = all[i - 1];
                    rep = 3 + this.bits(2);
                }
                else if (sym === 17)
                    rep = 3 + this.bits(3);
                else
                    rep = 11 + this.bits(7);
                if (i + rep > nlen + ndist)
                    corrupt('too many code lengths');
                while (rep--)
                    all[i++] = len;
            }
        }
        if (all[256] === 0)
            corrupt('no end-of-block code');
        this.codes(huffman(all, nlen), huffman(all.subarray(nlen), ndist));
    }
    run() {
        let last = 0;
        while (!last) {
            last = this.bits(1);
            const type = this.bits(2);
            if (type === 0)
                this.stored();
            else if (type === 1)
                this.fixed();
            else if (type === 2)
                this.dynamic();
            else
                corrupt('bad block type');
        }
        return { bytes: this.out.subarray(0, this.length), end: this.pos };
    }
}
Inflater.fixedTables = null;
// zlib stream (RFC 1950) → bytes; `expected` is a size hint.
function inflateZlib(data, expected = 0) {
    if (data.length < 6)
        corrupt('zlib stream too short');
    const cmf = data[0], flg = data[1];
    if ((cmf & 15) !== 8 || ((cmf << 8) | flg) % 31 !== 0 || flg & 32)
        corrupt('bad zlib header');
    const { bytes, end } = new Inflater(data, 2, expected).run();
    if (end + 4 > data.length)
        corrupt('zlib checksum missing');
    let a = 1, b = 0;
    for (let i = 0; i < bytes.length; i++) {
        a = (a + bytes[i]) % 65521;
        b = (b + a) % 65521;
    }
    const want = ((data[end] << 24) | (data[end + 1] << 16) | (data[end + 2] << 8) | data[end + 3]) >>> 0;
    if (((b << 16) | a) >>> 0 !== want)
        corrupt('zlib checksum mismatch');
    return bytes;
}
// ---- PNG ----
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS = {
    0: [1, 2, 4, 8, 16],
    2: [8, 16],
    3: [1, 2, 4, 8],
    4: [8, 16],
    6: [8, 16],
};
let crcTable = null;
function crc32(data, start, end) {
    if (!crcTable) {
        crcTable = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++)
                c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            crcTable[n] = c >>> 0;
        }
    }
    let c = 0xffffffff;
    for (let i = start; i < end; i++)
        c = crcTable[(c ^ data[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}
// A big-endian 32-bit unsigned integer at `o`.
const readU32 = (bytes, o) => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
// Checks the signature and walks the chunks up to IEND, checking each CRC and the IHDR.
function readChunks(bytes) {
    const u32 = (o) => readU32(bytes, o);
    if (bytes.length < 8 || SIGNATURE.some((b, i) => bytes[i] !== b))
        throw new Error('PNG: not a PNG file');
    let pos = 8;
    const chunks = { header: null, palette: null, trns: null, idat: [] };
    let ended = false;
    while (!ended) {
        if (pos + 12 > bytes.length)
            throw new Error('PNG: file ends early');
        const len = u32(pos);
        const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
        const start = pos + 8, end = start + len;
        if (end + 4 > bytes.length)
            throw new Error(`PNG: ${type} chunk ends early`);
        if (crc32(bytes, pos + 4, end) !== u32(end))
            throw new Error(`PNG: bad CRC in ${type} chunk`);
        const data = bytes.subarray(start, end);
        if (type === 'IHDR') {
            if (len !== 13)
                throw new Error('PNG: bad IHDR');
            chunks.header = {
                width: u32(start),
                height: u32(start + 4),
                depth: data[8],
                type: data[9],
            };
            if (data[10] !== 0 || data[11] !== 0)
                throw new Error('PNG: unknown compression or filter method');
            if (data[12] !== 0)
                throw new Error('PNG: interlaced images are not supported; save without interlacing');
        }
        else if (type === 'PLTE')
            chunks.palette = data;
        else if (type === 'tRNS')
            chunks.trns = data;
        else if (type === 'IDAT')
            chunks.idat.push(data);
        else if (type === 'IEND')
            ended = true;
        pos = end + 4;
    }
    return chunks;
}
// Checks that the header and chunks describe an image this decoder can read.
function checkChunks(chunks) {
    const { header, palette, idat } = chunks;
    if (!header)
        throw new Error('PNG: no IHDR chunk');
    const { width, height, depth, type } = header;
    const channels = CHANNELS[type];
    if (!channels || !DEPTHS[type].includes(depth))
        throw new Error(`PNG: colour type ${type} with bit depth ${depth} is not valid`);
    if (width < 1 || height < 1 || width > IMAGE_MAX_SIZE || height > IMAGE_MAX_SIZE)
        throw new Error(`PNG: ${width}x${height} is outside 1..${IMAGE_MAX_SIZE} on a side`);
    if (type === 3 && !palette)
        throw new Error('PNG: palette image without PLTE');
    if (!idat.length)
        throw new Error('PNG: no IDAT chunk');
    return header;
}
// The IDAT chunks joined and inflated: the filtered rows, each led by its filter byte.
function inflateIdat(idat, height, rowBytes) {
    let total = 0;
    for (const c of idat)
        total += c.length;
    const z = new Uint8Array(total);
    let o = 0;
    for (const c of idat)
        z.set(c, (o += c.length) - c.length);
    const raw = inflateZlib(z, height * (rowBytes + 1));
    if (raw.length < height * (rowBytes + 1))
        throw new Error('PNG: image data is too short');
    return raw;
}
// Undoes the row filters: the rows without their filter bytes. `bpp` is the filter's byte
// step (bytes per pixel, at least 1).
function unfilter(raw, height, rowBytes, bpp) {
    const rows = new Uint8Array(height * rowBytes);
    for (let y = 0; y < height; y++) {
        const f = raw[y * (rowBytes + 1)], src = y * (rowBytes + 1) + 1, dst = y * rowBytes, up = dst - rowBytes;
        for (let i = 0; i < rowBytes; i++) {
            const x = raw[src + i];
            const a = i >= bpp ? rows[dst + i - bpp] : 0;
            const b = y > 0 ? rows[up + i] : 0;
            const c = y > 0 && i >= bpp ? rows[up + i - bpp] : 0;
            let v;
            if (f === 0)
                v = x;
            else if (f === 1)
                v = x + a;
            else if (f === 2)
                v = x + b;
            else if (f === 3)
                v = x + ((a + b) >> 1);
            else if (f === 4) {
                const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
                v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
            }
            else
                throw new Error(`PNG: unknown filter type ${f} on row ${y}`);
            rows[dst + i] = v & 255;
        }
    }
    return rows;
}
// The unfiltered samples as RGBA8, with palette and tRNS transparency applied.
function toRgba(rows, rowBytes, header, palette, trns) {
    const { width, height, depth, type } = header;
    const rgba = new Uint8Array(width * height * 4);
    const maxSample = (1 << depth) - 1;
    const sample = (row, index) => {
        if (depth === 8)
            return rows[row + index];
        if (depth === 16)
            return (rows[row + index * 2] << 8) | rows[row + index * 2 + 1];
        const bit = index * depth;
        return (rows[row + (bit >> 3)] >> (8 - depth - (bit & 7))) & maxSample;
    };
    const to8 = (v) => (depth === 16 ? v >> 8 : depth === 8 ? v : (v * 255) / maxSample);
    const key = (i) => trns && trns.length >= i * 2 + 2 ? (trns[i * 2] << 8) | trns[i * 2 + 1] : -1;
    const grayKey = key(0), rKey = key(0), gKey = key(1), bKey = key(2);
    for (let y = 0; y < height; y++) {
        const row = y * rowBytes;
        for (let x = 0; x < width; x++) {
            const out = (y * width + x) * 4;
            let r, g, b, a;
            if (type === 0) {
                const v = sample(row, x);
                r = g = b = to8(v);
                a = v === grayKey ? 0 : 255;
            }
            else if (type === 2) {
                const rv = sample(row, x * 3), gv = sample(row, x * 3 + 1), bv = sample(row, x * 3 + 2);
                r = to8(rv);
                g = to8(gv);
                b = to8(bv);
                a = rv === rKey && gv === gKey && bv === bKey ? 0 : 255;
            }
            else if (type === 3) {
                const i = sample(row, x);
                if (i * 3 + 2 >= palette.length)
                    throw new Error(`PNG: palette index ${i} at (${x}, ${y}) is past the palette`);
                r = palette[i * 3];
                g = palette[i * 3 + 1];
                b = palette[i * 3 + 2];
                a = trns && i < trns.length ? trns[i] : 255;
            }
            else if (type === 4) {
                r = g = b = to8(sample(row, x * 2));
                a = to8(sample(row, x * 2 + 1));
            }
            else {
                r = to8(sample(row, x * 4));
                g = to8(sample(row, x * 4 + 1));
                b = to8(sample(row, x * 4 + 2));
                a = to8(sample(row, x * 4 + 3));
            }
            rgba[out] = r;
            rgba[out + 1] = g;
            rgba[out + 2] = b;
            rgba[out + 3] = a;
        }
    }
    return rgba;
}
// A PNG file's pixels as RGBA8: read the chunks, inflate, unfilter, convert.
function decodePng(bytes) {
    const chunks = readChunks(bytes);
    const header = checkChunks(chunks);
    const { width, height, depth, type } = header;
    const channels = CHANNELS[type];
    const rowBytes = Math.ceil((width * channels * depth) / 8);
    const raw = inflateIdat(chunks.idat, height, rowBytes);
    const rows = unfilter(raw, height, rowBytes, Math.max(1, (channels * depth) >> 3));
    const rgba = toRgba(rows, rowBytes, header, chunks.palette, chunks.trns);
    return { width, height, rgba };
}
// A PNG file as an Image2d.
function imageFromPng(bytes) {
    const { width, height, rgba } = decodePng(bytes);
    return Image2d.fromRgba(width, height, rgba);
}
export { decodePng, imageFromPng, inflateZlib };
