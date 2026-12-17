import { checkPerRow, whole } from './PlaneTypes.js';
import { ArrayBook, pack, unpack } from './ArrayBook.js';
import { findPlane, namePlane, plain, planeArrays } from './PlaneState.js';
import { checkSprites, spriteLayers } from './PlaneSprites.js';
import { checkScroll, scrollLine } from './PlaneScroll.js';
import { checkRotation, rotationLine } from './PlaneRotation.js';
import { checkWindow, checkWindowUse, coverLine, spanAt, } from './PlaneWindow.js';
import { PlaneRow, checkOffset, colorAt, rgba15 } from './PlaneMix.js';
const COLORS = 2048;
class PlaneUnit {
    constructor(width = 320, height = 224, book = new ArrayBook()) {
        this.width = width;
        this.height = height;
        this.book = book;
        // The color memory: BGR555 colors. A plane's color 0 is transparent whatever is here.
        this.colors = new Uint16Array(COLORS);
        // Behind every layer: one color, or one per row.
        this.back = 0;
        // The color offset added to the back color.
        this.backOffset = null;
        // What layers with `lineColor` mix with: one color, or one per row.
        this.lineColor = 0;
        // Mixing adds the colors whole instead of by their parts.
        this.add = false;
        this.scrolls = [null, null, null, null];
        this.rotations = [null, null];
        this.windows = [null, null];
        this.offsets = { a: [0, 0, 0], b: [0, 0, 0] };
        this.sprites = { priority: 4 };
        // Made once and used for every row.
        this.lut = new Int32Array(COLORS);
        whole(width, 'picture width', 8, 1024);
        whole(height, 'picture height', 1, 1024);
        this.row = new PlaneRow(width);
        this.source = new Int32Array(width);
        this.hide = new Uint8Array(width);
        this.keep = new Uint8Array(width);
    }
    // Scroll plane 0..3, or null to turn it off.
    setScroll(index, o) {
        whole(index, 'number', 0, 3);
        if (o) {
            checkScroll(index, o, this.width, this.height);
            checkUses(o);
            planeArrays([o]).forEach((a) => this.book.add(a));
        }
        this.scrolls[index] = o;
    }
    // Rotation plane 0 or 1, or null to turn it off.
    setRotation(index, o) {
        whole(index, 'number', 0, 1);
        if (o) {
            checkRotation(o, this.height);
            checkUses(o);
            planeArrays([o]).forEach((a) => this.book.add(a));
        }
        this.rotations[index] = o;
    }
    // What is set for scroll plane 0..3 or rotation plane 0 or 1.
    scroll(index) {
        return this.scrolls[index] ?? null;
    }
    rotation(index) {
        return this.rotations[index] ?? null;
    }
    // Where the sprites go among the planes (all at priority 4 until set).
    setSprites(o) {
        checkSprites(o);
        checkUses(o);
        this.sprites = o;
    }
    // Window 0 or 1; null makes it empty.
    setWindow(index, w) {
        whole(index, 'window', 0, 1);
        if (w)
            checkWindow(w, this.height);
        this.windows[index] = w;
    }
    setOffset(which, o) {
        checkOffset(o);
        this.offsets[which] = o;
    }
    // The picture as RGBA, with `sprites` (its size) among the planes. Writes into `out` when
    // given.
    render(sprites = null, out = new Uint8ClampedArray(this.width * this.height * 4)) {
        const { width, height, row, source } = this;
        if (out.length !== width * height * 4)
            throw new RangeError(`RGBA size ${out.length}`);
        if (typeof this.back !== 'number')
            checkPerRow(this.back, 'back', height);
        if (typeof this.lineColor !== 'number')
            checkPerRow(this.lineColor, 'lineColor', height);
        const layers = this.layers(sprites);
        const how = this.finishes(layers);
        const plain = how.every((f) => f.mix < 0 && !f.offset);
        const px = new Int32Array(out.buffer, out.byteOffset, width * height);
        for (let i = 0; i < COLORS; i++)
            this.lut[i] = rgba15(this.colors[i]);
        for (let y = 0; y < height; y++) {
            const w0 = spanAt(this.windows[0], y), w1 = spanAt(this.windows[1], y);
            row.clear(colorAt(this.back, y), plain);
            for (let i = 0; i < layers.length; i++) {
                const { options, line } = layers[i];
                line(y, source);
                const hide = this.cover(options.window, w0, w1, this.hide);
                if (plain)
                    row.cover(source, hide);
                else
                    row.stack(source, i + 1, hide, this.cover(options.mixWindow, w0, w1, this.keep));
            }
            if (!plain)
                row.finish(how, colorAt(this.lineColor, y), this.add);
            px.set(row.top, y * width);
        }
        return out;
    }
    // Everything set, the color memory, and what is in the planes' arrays.
    snapshot() {
        const { book, scrolls, rotations } = this;
        return {
            width: this.width,
            height: this.height,
            colors: pack(this.colors),
            back: plain(this.back),
            backOffset: this.backOffset,
            lineColor: plain(this.lineColor),
            add: this.add,
            scrolls: scrolls.map((o) => o && namePlane(o, book)),
            rotations: rotations.map((o) => o && namePlane(o, book)),
            windows: plain(this.windows),
            offsets: plain(this.offsets),
            sprites: plain(this.sprites),
            arrays: book.save(planeArrays([...scrolls, ...rotations])),
        };
    }
    restore(s) {
        if (s.width !== this.width || s.height !== this.height)
            throw new RangeError(`quad snapshot of ${s.width}x${s.height} planes`);
        this.book.load(s.arrays);
        unpack(s.colors, this.colors);
        this.back = plain(s.back);
        this.backOffset = s.backOffset;
        this.lineColor = plain(s.lineColor);
        this.add = s.add;
        s.scrolls.forEach((o, i) => this.setScroll(i, o && findPlane(o, this.book)));
        s.rotations.forEach((o, i) => this.setRotation(i, o && findPlane(o, this.book)));
        s.windows.forEach((w, i) => this.setWindow(i, plain(w)));
        this.setOffset('a', s.offsets.a);
        this.setOffset('b', s.offsets.b);
        this.setSprites(plain(s.sprites));
    }
    cover(use, w0, w1, out) {
        if (!use)
            return null;
        coverLine(use, w0, w1, out);
        return out;
    }
    // The layers that are shown, back to front.
    layers(sprites) {
        const [r0, r1] = this.rotations;
        if (r0 && r1 && this.scrolls.some((s) => s))
            throw new RangeError('two rotation planes leave no room for scroll planes');
        const front = [];
        if (sprites)
            front.push(...this.spriteLayers(sprites));
        for (const o of [r0, r1])
            if (o)
                front.push({ options: o, line: (y, out) => rotationLine(o, y, this.lut, out) });
        for (const o of this.scrolls)
            if (o)
                front.push({ options: o, line: (y, out) => scrollLine(o, y, this.lut, out) });
        // The sort keeps the order of equal priorities, so reversing first leaves the front-most
        // of them last.
        return front
            .filter(({ options }) => options.priority > 0)
            .reverse()
            .sort((a, b) => a.options.priority - b.options.priority);
    }
    spriteLayers(sprites) {
        const { width, height } = this;
        if (sprites.width !== width || sprites.height !== height)
            throw new RangeError(`sprites of ${sprites.width}x${sprites.height} on ${width}x${height}`);
        return spriteLayers(sprites, this.sprites, this.lut);
    }
    // How each layer finishes, after the back color (number 0).
    finishes(layers) {
        const offset = this.backOffset ? this.offsets[this.backOffset] : null;
        return [
            { mix: -1, lineColor: false, offset },
            ...layers.map(({ options: o }) => ({
                mix: o.mix ?? -1,
                lineColor: !!o.lineColor,
                offset: o.offset ? this.offsets[o.offset] : null,
            })),
        ];
    }
}
function checkUses(o) {
    checkWindowUse(o.window);
    checkWindowUse(o.mixWindow);
    if (o.lineColor && o.mix === undefined)
        throw new RangeError('plane lineColor needs a mix');
}
export { PlaneUnit };
