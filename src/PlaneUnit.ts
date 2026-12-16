// The background planes and the sprite picture put together, the way the quad-drawing
// consoles' second video chip did, anew for every row:
// - up to four scroll planes, and one rotation plane with them; two rotation planes leave
//   no room for scroll planes;
// - the sprites are one picture (a SpriteBuffer) whose pixels choose among four priorities
//   and four mixes, so planes can go between them;
// - higher priorities are in front; at the same one the order is sprites, rotation 0 and 1,
//   scroll 0, 1, 2 and 3. Behind everything is the back color;
// - a layer can be mixed with what is right behind it (or with a line color), have a color
//   offset added, and be hidden or kept from mixing by two windows.
// The manuals do not say how colors are rounded: channels are widened from 5 to 8 bits
// first, then mixed and rounded down.
// What is set stays until it is set again; the pictures themselves are not kept.
import { SpriteBuffer } from './SpriteBuffer.js';
import { PerRow, PlaneLayer, checkPerRow, whole } from './PlaneTypes.js';
import { ArrayBook, pack, unpack } from './ArrayBook.js';
import { PlaneSnapshot, findPlane, namePlane, plain, planeArrays } from './PlaneState.js';
import { SpriteOptions, checkSprites, spriteLayers } from './PlaneSprites.js';
import { ScrollOptions, checkScroll, scrollLine } from './PlaneScroll.js';
import { RotationOptions, checkRotation, rotationLine } from './PlaneRotation.js';
import {
  PlaneSpan,
  PlaneWindow,
  checkWindow,
  checkWindowUse,
  coverLine,
  spanAt,
} from './PlaneWindow.js';
import { ColorOffset, Finish, PlaneRow, checkOffset, colorAt, rgba15 } from './PlaneMix.js';

// Writes row y of a layer as RGBA colors, 0 where it is transparent.
type LineSource = (y: number, out: Int32Array) => void;
type Layer = { options: PlaneLayer; line: LineSource };

const COLORS = 2048;

class PlaneUnit {
  // The color memory: BGR555 colors. A plane's color 0 is transparent whatever is here.
  readonly colors = new Uint16Array(COLORS);
  // Behind every layer: one color, or one per row.
  back: number | PerRow = 0;
  // The color offset added to the back color.
  backOffset: 'a' | 'b' | null = null;
  // What layers with `lineColor` mix with: one color, or one per row.
  lineColor: number | PerRow = 0;
  // Mixing adds the colors whole instead of by their parts.
  add = false;
  private readonly scrolls: (ScrollOptions | null)[] = [null, null, null, null];
  private readonly rotations: (RotationOptions | null)[] = [null, null];
  private readonly windows: (PlaneWindow | null)[] = [null, null];
  private readonly offsets: Record<'a' | 'b', ColorOffset> = { a: [0, 0, 0], b: [0, 0, 0] };
  private sprites: SpriteOptions = { priority: 4 };
  // Made once and used for every row.
  private readonly lut = new Int32Array(COLORS);
  private readonly row: PlaneRow;
  private readonly source: Int32Array;
  private readonly hide: Uint8Array;
  private readonly keep: Uint8Array;

  constructor(
    readonly width = 320,
    readonly height = 224,
    private readonly book = new ArrayBook(),
  ) {
    whole(width, 'picture width', 8, 1024);
    whole(height, 'picture height', 1, 1024);
    this.row = new PlaneRow(width);
    this.source = new Int32Array(width);
    this.hide = new Uint8Array(width);
    this.keep = new Uint8Array(width);
  }

  // Scroll plane 0..3, or null to turn it off.
  setScroll(index: number, o: ScrollOptions | null): void {
    whole(index, 'number', 0, 3);
    if (o) {
      checkScroll(index, o, this.width, this.height);
      checkUses(o);
      planeArrays([o]).forEach((a) => this.book.add(a));
    }
    this.scrolls[index] = o;
  }

  // Rotation plane 0 or 1, or null to turn it off.
  setRotation(index: number, o: RotationOptions | null): void {
    whole(index, 'number', 0, 1);
    if (o) {
      checkRotation(o, this.height);
      checkUses(o);
      planeArrays([o]).forEach((a) => this.book.add(a));
    }
    this.rotations[index] = o;
  }

  // What is set for scroll plane 0..3 or rotation plane 0 or 1.
  scroll(index: number): ScrollOptions | null {
    return this.scrolls[index] ?? null;
  }

  rotation(index: number): RotationOptions | null {
    return this.rotations[index] ?? null;
  }

  // Where the sprites go among the planes (all at priority 4 until set).
  setSprites(o: SpriteOptions): void {
    checkSprites(o);
    checkUses(o);
    this.sprites = o;
  }

  // Window 0 or 1; null makes it empty.
  setWindow(index: number, w: PlaneWindow | null): void {
    whole(index, 'window', 0, 1);
    if (w) checkWindow(w, this.height);
    this.windows[index] = w;
  }

  setOffset(which: 'a' | 'b', o: ColorOffset): void {
    checkOffset(o);
    this.offsets[which] = o;
  }

  // The picture as RGBA, with `sprites` (its size) among the planes. Writes into `out` when
  // given.
  render(
    sprites: SpriteBuffer | null = null,
    out = new Uint8ClampedArray(this.width * this.height * 4),
  ): Uint8ClampedArray {
    const { width, height, row, source } = this;
    if (out.length !== width * height * 4) throw new RangeError(`RGBA size ${out.length}`);
    if (typeof this.back !== 'number') checkPerRow(this.back, 'back', height);
    if (typeof this.lineColor !== 'number') checkPerRow(this.lineColor, 'lineColor', height);
    const layers = this.layers(sprites);
    const how = this.finishes(layers);
    const plain = how.every((f) => f.mix < 0 && !f.offset);
    const px = new Int32Array(out.buffer, out.byteOffset, width * height);
    for (let i = 0; i < COLORS; i++) this.lut[i] = rgba15(this.colors[i]!);
    for (let y = 0; y < height; y++) {
      const w0 = spanAt(this.windows[0]!, y),
        w1 = spanAt(this.windows[1]!, y);
      row.clear(colorAt(this.back, y), plain);
      for (let i = 0; i < layers.length; i++) {
        const { options, line } = layers[i]!;
        line(y, source);
        const hide = this.cover(options.window, w0, w1, this.hide);
        if (plain) row.cover(source, hide);
        else row.stack(source, i + 1, hide, this.cover(options.mixWindow, w0, w1, this.keep));
      }
      if (!plain) row.finish(how, colorAt(this.lineColor, y), this.add);
      px.set(row.top, y * width);
    }
    return out;
  }

  // Everything set, the color memory, and what is in the planes' arrays.
  snapshot(): PlaneSnapshot {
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

  restore(s: PlaneSnapshot): void {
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

  private cover(
    use: PlaneLayer['window'],
    w0: PlaneSpan,
    w1: PlaneSpan,
    out: Uint8Array,
  ): Uint8Array | null {
    if (!use) return null;
    coverLine(use, w0, w1, out);
    return out;
  }

  // The layers that are shown, back to front.
  private layers(sprites: SpriteBuffer | null): Layer[] {
    const [r0, r1] = this.rotations;
    if (r0 && r1 && this.scrolls.some((s) => s))
      throw new RangeError('two rotation planes leave no room for scroll planes');
    const front: Layer[] = [];
    if (sprites) front.push(...this.spriteLayers(sprites));
    for (const o of [r0, r1])
      if (o) front.push({ options: o, line: (y, out) => rotationLine(o, y, this.lut, out) });
    for (const o of this.scrolls)
      if (o) front.push({ options: o, line: (y, out) => scrollLine(o, y, this.lut, out) });
    // The sort keeps the order of equal priorities, so reversing first leaves the front-most
    // of them last.
    return front
      .filter(({ options }) => options.priority > 0)
      .reverse()
      .sort((a, b) => a.options.priority - b.options.priority);
  }

  private spriteLayers(sprites: SpriteBuffer): Layer[] {
    const { width, height } = this;
    if (sprites.width !== width || sprites.height !== height)
      throw new RangeError(`sprites of ${sprites.width}x${sprites.height} on ${width}x${height}`);
    return spriteLayers(sprites, this.sprites, this.lut);
  }

  // How each layer finishes, after the back color (number 0).
  private finishes(layers: readonly Layer[]): Finish[] {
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

function checkUses(o: Omit<PlaneLayer, 'priority' | 'mix'> & { mix?: unknown }): void {
  checkWindowUse(o.window);
  checkWindowUse(o.mixWindow);
  if (o.lineColor && o.mix === undefined) throw new RangeError('plane lineColor needs a mix');
}

export { PlaneUnit };
