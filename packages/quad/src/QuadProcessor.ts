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
import { LineOptions, QuadCorners, QuadOptions, QuadPoint, QuadTexture } from './QuadTypes.js';
import { quad, quadLine } from './QuadRaster.js';
import { ArrayBook, pack, unpack } from './ArrayBook.js';
import { QuadVram, VramSnapshot } from './QuadVram.js';

// 'inside' draws only in the clip rectangle, 'outside' only out of it.
type ClipUse = { clip?: 'inside' | 'outside' };
type CommandOptions = QuadOptions & ClipUse;
type LineCommandOptions = LineOptions & ClipUse;
type SpriteFlips = { flipX?: boolean; flipY?: boolean };

// How many commands did something, and where the first one was.
type QuadNote = { count: number; x: number; y: number };
// What a frame's commands asked of the chip, for QuadLimits.
type QuadWork = {
  // Pixels visited (SpriteBuffer.visited), and those of commands that read the picture back:
  // blend and shadow.
  pixels: number;
  mixed: number;
  // Commands with a corner out of the chip's range, and those that shade or mix palette
  // codes. A texture with words of its own is taken to hold only colors.
  far: QuadNote;
  codes: QuadNote;
};
// `picture` is null when it is left out.
type ProcessorSnapshot = { picture: string | null; vram: VramSnapshot };

// The range of a corner's coordinates.
const CORNER_MIN = -1024,
  CORNER_MAX = 1023;
// A command and its gouraud table, in bytes.
const COMMAND_BYTES = 32 + 8;
const PICTURE_WIDTH = 512,
  PICTURE_HEIGHT = 256;

class QuadProcessor {
  readonly vram: QuadVram;
  // Commands drawn since begin().
  commands = 0;
  // What they asked for.
  work = noWork();
  private drawing: SpriteBuffer;
  private showing: SpriteBuffer;
  private begun = false;
  private originX = 0;
  private originY = 0;
  private inside = { x: 0, y: 0, w: 0, h: 0 };
  private readonly flat = { w: 1, h: 1, texels: new Uint16Array(1) };

  constructor(
    readonly width = 320,
    readonly height = 224,
    readonly maxCommands = 1024,
    book = new ArrayBook(),
  ) {
    if (width > PICTURE_WIDTH || height > PICTURE_HEIGHT)
      throw new RangeError(`quad picture ${width}x${height}, at most 512x256`);
    if (!Number.isInteger(maxCommands) || maxCommands < 1)
      throw new RangeError(`quad commands ${maxCommands}`);
    this.vram = new QuadVram(maxCommands * COMMAND_BYTES, book);
    this.drawing = new SpriteBuffer(width, height);
    this.showing = new SpriteBuffer(width, height);
  }

  // The finished picture, for PlaneUnit.render.
  get shown(): SpriteBuffer {
    return this.showing;
  }

  // What setOrigin and setClip last set.
  get origin(): QuadPoint {
    return { x: this.originX, y: this.originY };
  }

  get clip(): { x: number; y: number; w: number; h: number } {
    return { ...this.inside };
  }

  // Starts a frame: fills the picture with `erase` (empty when left out), and puts the
  // origin at the top left and the clip rectangle around everything.
  begin(erase = 0): void {
    this.drawing.pixels.fill(erase);
    this.begun = true;
    this.commands = 0;
    this.work = noWork();
    this.setOrigin(0, 0);
    this.setClip(0, 0, this.width, this.height);
  }

  // Shows the picture drawn since begin().
  end(): void {
    if (!this.begun) throw new Error('quad end() without begin()');
    this.begun = false;
    [this.drawing, this.showing] = [this.showing, this.drawing];
  }

  // The loaded textures, with the picture on show if `picture` is set. Restoring without one
  // empties it.
  snapshot(picture = false): ProcessorSnapshot {
    if (this.begun) throw new Error('quad snapshot between begin() and end()');
    return { picture: picture ? pack(this.showing.pixels) : null, vram: this.vram.snapshot() };
  }

  restore(s: ProcessorSnapshot): void {
    this.vram.restore(s.vram);
    unpack(s.picture ?? '', this.showing.pixels);
    this.begun = false;
    this.commands = 0;
    this.work = noWork();
  }

  // Where coordinates count from, for the commands after this one.
  setOrigin(x: number, y: number): void {
    if (!Number.isInteger(x) || !Number.isInteger(y)) throw new RangeError(`quad origin ${x},${y}`);
    [this.originX, this.originY] = [x, y];
  }

  // The clip rectangle, on the picture (the origin does not move it), for the commands after
  // this one that use it.
  setClip(x: number, y: number, w: number, h: number): void {
    if (![x, y, w, h].every(Number.isInteger) || w < 0 || h < 0)
      throw new RangeError(`quad clip ${w}x${h} at ${x},${y}`);
    this.inside = { x, y, w, h };
  }

  // A texture at full size, its top left at (x, y).
  sprite(tex: QuadTexture, x: number, y: number, o: CommandOptions & SpriteFlips = {}): void {
    this.scaled(tex, { x, y }, { x: x + tex.w - 1, y: y + tex.h - 1 }, o);
  }

  // A texture stretched over the upright box from pixel a (its top left) to c (its bottom
  // right), both drawn. With a past c it is mirrored; flips mirror it in the box.
  scaled(tex: QuadTexture, a: QuadPoint, c: QuadPoint, o: CommandOptions & SpriteFlips = {}): void {
    const [left, right] = o.flipX ? [c.x, a.x] : [a.x, c.x],
      [top, bottom] = o.flipY ? [c.y, a.y] : [a.y, c.y];
    const corner = (x: number, y: number) => ({ x, y });
    this.quad(
      tex,
      [corner(left, top), corner(right, top), corner(right, bottom), corner(left, bottom)],
      o,
    );
  }

  // A texture over any four corners (see QuadRaster).
  quad(tex: QuadTexture, corners: QuadCorners, o: CommandOptions = {}): void {
    if (!this.vram.has(tex)) throw new Error(`a ${tex.w}x${tex.h} texture that is not loaded`);
    const at = this.moved(corners);
    this.draw(o, at, isCoded(tex), (fb) => quad(fb, tex, at, o));
  }

  // Four corners filled with one color (quadColor or paletteCode).
  polygon(color: number, corners: QuadCorners, o: CommandOptions = {}): void {
    this.flat.texels[0] = color;
    const at = this.moved(corners);
    this.draw(o, at, isCode(color), (fb) => quad(fb, this.flat, at, o));
  }

  // A line of one color.
  line(color: number, a: QuadPoint, b: QuadPoint, o: LineCommandOptions = {}): void {
    const at = [this.move(a), this.move(b)] as const;
    this.draw(o, at, isCode(color), (fb) => quadLine(fb, color, at[0], at[1], o));
  }

  // The four sides of a quad as one command. Each corner is drawn by both its lines, so
  // half-transparent ones show.
  outline(color: number, corners: QuadCorners, o: CommandOptions = {}): void {
    const { gouraud: g, ...rest } = o,
      at = this.moved(corners);
    this.draw(o, at, isCode(color), (fb) => {
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) & 3;
        quadLine(fb, color, at[i]!, at[j]!, g ? { ...rest, gouraud: [g[i]!, g[j]!] } : rest);
      }
    });
  }

  // Counts a command and runs it with its clipping. `codes` says it draws palette codes.
  private draw(
    o: ClipUse & Pick<CommandOptions, 'calc'> & { gouraud?: unknown },
    at: readonly QuadPoint[],
    codes: boolean,
    run: (fb: SpriteBuffer) => void,
  ): void {
    if (!this.begun) throw new Error('quad command outside begin() and end()');
    if (this.commands >= this.maxCommands)
      throw new RangeError(`more than ${this.maxCommands} quad commands in a frame`);
    this.commands++;
    const fb = this.drawing,
      { x, y, w, h } = this.inside,
      { work } = this,
      before = fb.visited;
    if (o.clip === 'inside') fb.setClip(x, y, w, h);
    else if (o.clip === 'outside') fb.setHole(x, y, w, h);
    try {
      run(fb);
    } finally {
      fb.resetClip();
      fb.resetHole();
    }
    const pixels = fb.visited - before;
    work.pixels += pixels;
    if (o.calc === 'blend' || o.calc === 'shadow') work.mixed += pixels;
    if (at.some(isFar)) note(work.far, at);
    if (codes && (o.gouraud || o.calc === 'half' || o.calc === 'blend')) note(work.codes, at);
  }

  private move(p: QuadPoint): QuadPoint {
    return { x: p.x + this.originX, y: p.y + this.originY };
  }

  private moved(c: QuadCorners): QuadCorners {
    return [this.move(c[0]), this.move(c[1]), this.move(c[2]), this.move(c[3])];
  }
}

const noWork = (): QuadWork => ({
  pixels: 0,
  mixed: 0,
  far: { count: 0, x: 0, y: 0 },
  codes: { count: 0, x: 0, y: 0 },
});

const isFar = ({ x, y }: QuadPoint) => Math.min(x, y) < CORNER_MIN || Math.max(x, y) > CORNER_MAX;

function note(n: QuadNote, at: readonly QuadPoint[]): void {
  if (!n.count++) [n.x, n.y] = [at[0]!.x, at[0]!.y];
}

const isCode = (c: number) => c !== 0 && !(c & 0x8000);

// Whether a texture can draw palette codes.
function isCoded(tex: QuadTexture): boolean {
  return 'colors' in tex || ('table' in tex && tex.table.some((c, i) => i > 0 && isCode(c)));
}

export {
  ProcessorSnapshot,
  QuadWork,
  QuadNote,
  CORNER_MIN,
  CORNER_MAX,
  QuadProcessor,
  CommandOptions,
  LineCommandOptions,
  SpriteFlips,
  ClipUse,
};
