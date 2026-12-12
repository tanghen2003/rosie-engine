// Images, frames and tilesets for Stage.
//
// Pixels are packed RGBA in a Uint32Array: r | g << 8 | b << 16 | a << 24. On a
// little-endian machine (every browser's target) the bytes are in canvas ImageData order,
// so a Stage hands its picture to a canvas without converting it.
//
// Alpha is per pixel: 0 is transparent (skipped), 255 opaque, anything between blends.
// Images are loaded once (in `prepare`) and not changed afterwards: a Stage keeps no copy.
//
// Indexed images (IndexedImage) hold one byte per pixel, an index into a Palette chosen
// when the image is drawn. Changing the palette recolours every image drawn with it, as on
// a console: palette cycling, recolouring one sprite sheet, a damage flash. Index 0 is
// transparent unless the image says otherwise.
const IMAGE_MAX_SIZE = 4096;
function checkInt(v, name, min, max) {
    if (!Number.isInteger(v) || v < min || v > max)
        throw new RangeError(`${name} ${v}: must be an integer in ${min}..${max}`);
    return v;
}
// One color: r, g, b, a in 0..255.
function rgba(r, g, b, a = 255) {
    checkInt(r, 'red', 0, 255);
    checkInt(g, 'green', 0, 255);
    checkInt(b, 'blue', 0, 255);
    checkInt(a, 'alpha', 0, 255);
    return (r | (g << 8) | (b << 16) | (a << 24)) >>> 0;
}
class Image2d {
    constructor(width, height, pixels) {
        this.width = width;
        this.height = height;
        checkInt(width, 'image width', 1, IMAGE_MAX_SIZE);
        checkInt(height, 'image height', 1, IMAGE_MAX_SIZE);
        if (pixels && pixels.length !== width * height)
            throw new RangeError(`image pixels: ${pixels.length}, expected ${width * height}`);
        this.pixels = pixels ?? new Uint32Array(width * height);
    }
    // From RGBA bytes (width * height * 4), e.g. decoded at build time.
    static fromRgba(width, height, bytes) {
        const img = new Image2d(width, height);
        if (bytes.length !== width * height * 4)
            throw new RangeError(`image bytes: ${bytes.length}, expected ${width * height * 4}`);
        const p = img.pixels;
        for (let i = 0, o = 0; i < p.length; i++, o += 4)
            p[i] =
                (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0;
        return img;
    }
    get(x, y) {
        checkInt(x, 'x', 0, this.width - 1);
        checkInt(y, 'y', 0, this.height - 1);
        return this.pixels[y * this.width + x];
    }
    set(x, y, color) {
        checkInt(x, 'x', 0, this.width - 1);
        checkInt(y, 'y', 0, this.height - 1);
        this.pixels[y * this.width + x] = checkInt(color, 'color', 0, 0xffffffff);
    }
    // The rectangle (sx, sy, w, h) of this image; the whole image by default.
    frame(sx = 0, sy = 0, w = this.width - sx, h = this.height - sy) {
        return frameOf(this, sx, sy, w, h);
    }
    // Frames of a grid of `w` x `h` cells, row by row (a sprite sheet or animation strip).
    frames(w, h, count) {
        return framesOf(this, w, h, count);
    }
}
function frameOf(image, sx, sy, w, h) {
    checkInt(sx, 'frame x', 0, image.width - 1);
    checkInt(sy, 'frame y', 0, image.height - 1);
    checkInt(w, 'frame width', 1, image.width - sx);
    checkInt(h, 'frame height', 1, image.height - sy);
    return { image, sx, sy, w, h };
}
function framesOf(image, w, h, count) {
    checkInt(w, 'cell width', 1, image.width);
    checkInt(h, 'cell height', 1, image.height);
    const columns = Math.floor(image.width / w);
    const total = columns * Math.floor(image.height / h);
    const n = count === undefined ? total : checkInt(count, 'frame count', 1, total);
    const out = [];
    for (let i = 0; i < n; i++)
        out.push(frameOf(image, (i % columns) * w, Math.floor(i / columns) * h, w, h));
    return out;
}
const PALETTE_SIZE = 256;
// Up to 256 RGBA colours, changed freely (in present, from the game's state). A command
// keeps the colours as they were when it was added: change the palette between two
// commands and each draws with its own colours. Entries past `length` are transparent.
class Palette {
    constructor(colors) {
        this.colors = new Uint32Array(PALETTE_SIZE);
        // A command holds `colors`: the next change copies it first.
        this.held = false;
        this.length = checkInt(colors.length, 'palette length', 1, PALETTE_SIZE);
        for (let i = 0; i < colors.length; i++)
            this.colors[i] = checkInt(colors[i], `palette colour ${i}`, 0, 0xffffffff);
    }
    get(i) {
        return this.colors[checkInt(i, 'palette index', 0, this.length - 1)];
    }
    set(i, color) {
        checkInt(i, 'palette index', 0, this.length - 1);
        checkInt(color, 'color', 0, 0xffffffff);
        this.own();
        this.colors[i] = color;
    }
    // Sets entries from `start` on.
    setAll(colors, start = 0) {
        checkInt(start, 'palette start', 0, this.length - 1);
        checkInt(colors.length, 'palette colours', 0, this.length - start);
        for (let i = 0; i < colors.length; i++)
            checkInt(colors[i], 'color', 0, 0xffffffff);
        this.own();
        for (let i = 0; i < colors.length; i++)
            this.colors[start + i] = colors[i];
    }
    // Rotates the `count` entries from `start` by `by` places (palette cycling: water,
    // lava, a glowing sign). Entry start + i takes the colour of start + (i + by) mod count.
    cycle(start, count, by = 1) {
        checkInt(start, 'cycle start', 0, this.length - 1);
        checkInt(count, 'cycle count', 1, this.length - start);
        checkInt(by, 'cycle step', -0x7fffffff, 0x7fffffff);
        this.own();
        const old = this.colors.slice(start, start + count);
        const k = ((by % count) + count) % count;
        for (let i = 0; i < count; i++)
            this.colors[start + i] = old[(i + k) % count];
    }
    // The colours now (256 entries; past `length` they are 0), as an array later changes
    // leave alone. For drawing backends.
    snapshot() {
        this.held = true;
        return this.colors;
    }
    own() {
        if (!this.held)
            return;
        this.colors = this.colors.slice();
        this.held = false;
    }
}
// One byte per pixel, an index into the palette the image is drawn with (the draw's
// `palette`, else the image's own). With `transparentZero` (the default) index 0 draws
// nothing, as on the NES and SNES; otherwise it is a colour like any other.
class IndexedImage {
    constructor(width, height, indices, options = {}) {
        this.width = width;
        this.height = height;
        // Largest index per region, for the colorsPerTile style rule.
        this.largest = new Map();
        checkInt(width, 'image width', 1, IMAGE_MAX_SIZE);
        checkInt(height, 'image height', 1, IMAGE_MAX_SIZE);
        if (indices && indices.length !== width * height)
            throw new RangeError(`image indices: ${indices.length}, expected ${width * height}`);
        this.indices = indices ?? new Uint8Array(width * height);
        this.transparentZero = options.transparentZero ?? true;
        this.palette = options.palette;
    }
    // An indexed copy of an RGBA image: each colour becomes its index in `palette` (fully
    // transparent pixels become 0). A colour not in the palette is an error that names it.
    static fromImage(image, palette) {
        const index = new Map();
        for (let i = palette.length - 1; i >= 0; i--)
            index.set(palette.get(i), i);
        const out = new IndexedImage(image.width, image.height, undefined, { palette });
        image.pixels.forEach((p, i) => {
            if (p >>> 24 === 0)
                return;
            const k = index.get(p);
            if (k === undefined)
                throw new RangeError(`colour #${(p >>> 0).toString(16).padStart(8, '0')} at (${i % image.width}, ${Math.floor(i / image.width)}) is not in the palette`);
            out.indices[i] = k;
        });
        return out;
    }
    get(x, y) {
        checkInt(x, 'x', 0, this.width - 1);
        checkInt(y, 'y', 0, this.height - 1);
        return this.indices[y * this.width + x];
    }
    set(x, y, index) {
        checkInt(x, 'x', 0, this.width - 1);
        checkInt(y, 'y', 0, this.height - 1);
        this.indices[y * this.width + x] = checkInt(index, 'index', 0, 255);
        this.largest.clear();
    }
    frame(sx = 0, sy = 0, w = this.width - sx, h = this.height - sy) {
        return frameOf(this, sx, sy, w, h);
    }
    frames(w, h, count) {
        return framesOf(this, w, h, count);
    }
    // The largest index in the rectangle (remembered; set() forgets).
    maxIndex(sx, sy, w, h) {
        const key = ((sy * this.width + sx) * IMAGE_MAX_SIZE + w) * IMAGE_MAX_SIZE + h;
        let m = this.largest.get(key);
        if (m === undefined) {
            m = 0;
            for (let y = sy; y < sy + h; y++)
                for (let x = sx; x < sx + w; x++)
                    m = Math.max(m, this.indices[y * this.width + x]);
            this.largest.set(key, m);
        }
        return m;
    }
}
function tileset(image, size) {
    checkInt(size, 'tile size', 1, Math.min(256, image.width, image.height));
    const columns = Math.floor(image.width / size);
    const count = columns * Math.floor(image.height / size);
    // An indexed tileset's colours depend on the palette: never copied as opaque.
    if (image instanceof IndexedImage)
        return { image, size, columns, count, opaque: false };
    let opaque = true;
    for (let t = 0; t < count && opaque; t++) {
        const ox = (t % columns) * size, oy = Math.floor(t / columns) * size;
        for (let y = 0; y < size && opaque; y++)
            for (let x = 0; x < size; x++)
                if (image.pixels[(oy + y) * image.width + ox + x] >>> 24 !== 255) {
                    opaque = false;
                    break;
                }
    }
    return { image, size, columns, count, opaque };
}
// Tile attribute bits: palette number (0..15) in the low four bits.
const TILE_PALETTE = 0x0f;
const TILE_FLIP_X = 0x10;
const TILE_FLIP_Y = 0x20;
const TILE_FRONT = 0x40;
// A cell's attributes. `palette` picks which run of colours an indexed tileset draws with
// (Stage.tilemap's paletteSize); `front` puts the cell on the tilemap's frontLayer.
function tileAttr(o) {
    return (checkInt(o.palette ?? 0, 'tile palette', 0, TILE_PALETTE) |
        (o.flipX ? TILE_FLIP_X : 0) |
        (o.flipY ? TILE_FLIP_Y : 0) |
        (o.front ? TILE_FRONT : 0));
}
function tileMap(width, height, tiles, attrs) {
    checkInt(width, 'map width', 1, 65536);
    checkInt(height, 'map height', 1, 65536);
    if (tiles && tiles.length !== width * height)
        throw new RangeError(`map tiles: ${tiles.length}, expected ${width * height}`);
    if (attrs && attrs.length !== width * height)
        throw new RangeError(`map attributes: ${attrs.length}, expected ${width * height}`);
    const out = new Uint16Array(width * height);
    if (tiles)
        for (let i = 0; i < out.length; i++)
            out[i] = checkInt(tiles[i], 'tile', 0, 65535);
    const at = new Uint8Array(width * height);
    if (attrs)
        for (let i = 0; i < at.length; i++)
            at[i] = checkInt(attrs[i], 'tile attributes', 0, 127);
    return { width, height, tiles: out, attrs: at };
}
// The tile at tile coordinates (tx, ty). Outside the map: 0 (empty), or with `wrap` the
// tile the map repeats there (as Stage.tilemap draws it by default). For collision checks in
// `step`.
function tileAt(map, tx, ty, wrap = false) {
    checkInt(tx, 'tile x', -0x7fffffff, 0x7fffffff);
    checkInt(ty, 'tile y', -0x7fffffff, 0x7fffffff);
    if (wrap) {
        tx = ((tx % map.width) + map.width) % map.width;
        ty = ((ty % map.height) + map.height) % map.height;
    }
    else if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height)
        return 0;
    return map.tiles[ty * map.width + tx];
}
// Changes one tile (a door opens, a block breaks), and its attributes when given. Outside
// the map is an error.
function setTile(map, tx, ty, tile, attrs) {
    checkInt(tx, 'tile x', 0, map.width - 1);
    checkInt(ty, 'tile y', 0, map.height - 1);
    map.tiles[ty * map.width + tx] = checkInt(tile, 'tile', 0, 65535);
    if (attrs !== undefined)
        map.attrs[ty * map.width + tx] = checkInt(attrs, 'tile attributes', 0, 127);
}
export { rgba, Image2d, IndexedImage, Palette, PALETTE_SIZE, tileAttr, TILE_PALETTE, TILE_FLIP_X, TILE_FLIP_Y, TILE_FRONT, tileset, tileMap, tileAt, setTile, checkInt, IMAGE_MAX_SIZE, };
