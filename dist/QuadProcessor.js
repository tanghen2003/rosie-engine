// The quad-drawing chip: takes a frame's commands and draws them, in order, into one of two
// pictures while the other is shown.
// - begin() empties the picture to draw into; end() shows it. A frame that is not begun and
//   ended leaves the last picture on show.
// - Textures are loaded into its memory (QuadVram) before they are drawn. The commands lie
//   there too, so there is a most to each frame; one more throws.
// - Coordinates count from the origin. A command can keep to the clip rectangle or stay out
//   of it.
// - Commands are drawn at once rather than kept in a list: nothing can tell the difference,
//   as the picture is not seen before end().
import { SpriteBuffer } from './SpriteBuffer.js';
import { quad, quadLine } from './QuadRaster.js';
import { ArrayBook, pack, unpack } from './ArrayBook.js';
import { QuadVram } from './QuadVram.js';
// The range of a corner's coordinates.
const CORNER_MIN = -1024, CORNER_MAX = 1023;
// A command and its gouraud table, in bytes.
const COMMAND_BYTES = 32 + 8;
const PICTURE_WIDTH = 512, PICTURE_HEIGHT = 256;
class QuadProcessor {
    constructor(width = 320, height = 224, maxCommands = 1024, book = new ArrayBook()) {
        this.width = width;
        this.height = height;
        this.maxCommands = maxCommands;
        // Commands drawn since begin().
        this.commands = 0;
        // What they asked for.
        this.work = noWork();
        this.begun = false;
        this.originX = 0;
        this.originY = 0;
        this.inside = { x: 0, y: 0, w: 0, h: 0 };
        this.flat = { w: 1, h: 1, texels: new Uint16Array(1) };
        if (width > PICTURE_WIDTH || height > PICTURE_HEIGHT)
            throw new RangeError(`quad picture ${width}x${height}, at most 512x256`);
        if (!Number.isInteger(maxCommands) || maxCommands < 1)
            throw new RangeError(`quad commands ${maxCommands}`);
        this.vram = new QuadVram(maxCommands * COMMAND_BYTES, book);
        this.drawing = new SpriteBuffer(width, height);
        this.showing = new SpriteBuffer(width, height);
    }
    // The finished picture, for PlaneUnit.render.
    get shown() {
        return this.showing;
    }
    // What setOrigin and setClip last set.
    get origin() {
        return { x: this.originX, y: this.originY };
    }
    get clip() {
        return { ...this.inside };
    }
    // Starts a frame: fills the picture with `erase` (empty when left out), and puts the
    // origin at the top left and the clip rectangle around everything.
    begin(erase = 0) {
        this.drawing.pixels.fill(erase);
        this.begun = true;
        this.commands = 0;
        this.work = noWork();
        this.setOrigin(0, 0);
        this.setClip(0, 0, this.width, this.height);
    }
    // Shows the picture drawn since begin().
    end() {
        if (!this.begun)
            throw new Error('quad end() without begin()');
        this.begun = false;
        [this.drawing, this.showing] = [this.showing, this.drawing];
    }
    // The loaded textures, with the picture on show if `picture` is set. Restoring without one
    // empties it.
    snapshot(picture = false) {
        if (this.begun)
            throw new Error('quad snapshot between begin() and end()');
        return { picture: picture ? pack(this.showing.pixels) : null, vram: this.vram.snapshot() };
    }
    restore(s) {
        this.vram.restore(s.vram);
        unpack(s.picture ?? '', this.showing.pixels);
        this.begun = false;
        this.commands = 0;
        this.work = noWork();
    }
    // Where coordinates count from, for the commands after this one.
    setOrigin(x, y) {
        if (!Number.isInteger(x) || !Number.isInteger(y))
            throw new RangeError(`quad origin ${x},${y}`);
        [this.originX, this.originY] = [x, y];
    }
    // The clip rectangle, on the picture (the origin does not move it), for the commands after
    // this one that use it.
    setClip(x, y, w, h) {
        if (![x, y, w, h].every(Number.isInteger) || w < 0 || h < 0)
            throw new RangeError(`quad clip ${w}x${h} at ${x},${y}`);
        this.inside = { x, y, w, h };
    }
    // A texture at full size, its top left at (x, y).
    sprite(tex, x, y, o = {}) {
        this.scaled(tex, { x, y }, { x: x + tex.w - 1, y: y + tex.h - 1 }, o);
    }
    // A texture stretched over the upright box from pixel a (its top left) to c (its bottom
    // right), both drawn. With a past c it is mirrored; flips mirror it in the box.
    scaled(tex, a, c, o = {}) {
        const [left, right] = o.flipX ? [c.x, a.x] : [a.x, c.x], [top, bottom] = o.flipY ? [c.y, a.y] : [a.y, c.y];
        const corner = (x, y) => ({ x, y });
        this.quad(tex, [corner(left, top), corner(right, top), corner(right, bottom), corner(left, bottom)], o);
    }
    // A texture over any four corners (see QuadRaster).
    quad(tex, corners, o = {}) {
        if (!this.vram.has(tex))
            throw new Error(`a ${tex.w}x${tex.h} texture that is not loaded`);
        const at = this.moved(corners);
        this.draw(o, at, isCoded(tex), (fb) => quad(fb, tex, at, o));
    }
    // Four corners filled with one color (quadColor or paletteCode).
    polygon(color, corners, o = {}) {
        this.flat.texels[0] = color;
        const at = this.moved(corners);
        this.draw(o, at, isCode(color), (fb) => quad(fb, this.flat, at, o));
    }
    // A line of one color.
    line(color, a, b, o = {}) {
        const at = [this.move(a), this.move(b)];
        this.draw(o, at, isCode(color), (fb) => quadLine(fb, color, at[0], at[1], o));
    }
    // The four sides of a quad as one command. Each corner is drawn by both its lines, so
    // half-transparent ones show.
    outline(color, corners, o = {}) {
        const { gouraud: g, ...rest } = o, at = this.moved(corners);
        this.draw(o, at, isCode(color), (fb) => {
            for (let i = 0; i < 4; i++) {
                const j = (i + 1) & 3;
                quadLine(fb, color, at[i], at[j], g ? { ...rest, gouraud: [g[i], g[j]] } : rest);
            }
        });
    }
    // Counts a command and runs it with its clipping. `codes` says it draws palette codes.
    draw(o, at, codes, run) {
        if (!this.begun)
            throw new Error('quad command outside begin() and end()');
        if (this.commands >= this.maxCommands)
            throw new RangeError(`more than ${this.maxCommands} quad commands in a frame`);
        this.commands++;
        const fb = this.drawing, { x, y, w, h } = this.inside, { work } = this, before = fb.visited;
        if (o.clip === 'inside')
            fb.setClip(x, y, w, h);
        else if (o.clip === 'outside')
            fb.setHole(x, y, w, h);
        try {
            run(fb);
        }
        finally {
            fb.resetClip();
            fb.resetHole();
        }
        const pixels = fb.visited - before;
        work.pixels += pixels;
        if (o.calc === 'blend' || o.calc === 'shadow')
            work.mixed += pixels;
        if (at.some(isFar))
            note(work.far, at);
        if (codes && (o.gouraud || o.calc === 'half' || o.calc === 'blend'))
            note(work.codes, at);
    }
    move(p) {
        return { x: p.x + this.originX, y: p.y + this.originY };
    }
    moved(c) {
        return [this.move(c[0]), this.move(c[1]), this.move(c[2]), this.move(c[3])];
    }
}
const noWork = () => ({
    pixels: 0,
    mixed: 0,
    far: { count: 0, x: 0, y: 0 },
    codes: { count: 0, x: 0, y: 0 },
});
const isFar = ({ x, y }) => Math.min(x, y) < CORNER_MIN || Math.max(x, y) > CORNER_MAX;
function note(n, at) {
    if (!n.count++)
        [n.x, n.y] = [at[0].x, at[0].y];
}
const isCode = (c) => c !== 0 && !(c & 0x8000);
// Whether a texture can draw palette codes.
function isCoded(tex) {
    return 'colors' in tex || ('table' in tex && tex.table.some((c, i) => i > 0 && isCode(c)));
}
export { CORNER_MIN, CORNER_MAX, QuadProcessor, };
