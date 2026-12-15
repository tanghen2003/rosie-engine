// The sprite picture as layers among the planes: its pixels choose one of four priorities
// and one of four mixes (paletteCode), and pixels that end up alike make one layer.
import { SpriteBuffer } from './SpriteBuffer.js';
import { PlaneLayer, checkLayer } from './PlaneTypes.js';
import { rgbaTable } from './PlaneMix.js';

// As for a plane, but `priority` and `mix` can be lists of four to choose from. Colors
// (quadColor) always have the first of each. In a list of mixes null is not mixed.
type SpriteOptions = Omit<PlaneLayer, 'priority' | 'mix'> & {
  priority: number | readonly number[];
  mix?: number | readonly (number | null)[];
};

type SpriteLayer = {
  options: PlaneLayer;
  // Writes row y as RGBA colors, 0 where the layer has no pixel.
  line: (y: number, out: Int32Array) => void;
};

// The 16 ways a pixel can choose, as what the planes' mixing needs: priority and mix.
function choices(o: SpriteOptions): PlaneLayer[] {
  const { priority, mix, ...rest } = o;
  return Array.from({ length: 16 }, (_, i) => {
    const m = typeof mix === 'object' ? mix[i & 3] : mix;
    const p = typeof priority === 'object' ? priority[i >> 2]! : priority;
    return { ...rest, priority: p, ...(m === null || m === undefined ? {} : { mix: m }) };
  });
}

function checkSprites(o: SpriteOptions): void {
  for (const list of [o.priority, o.mix])
    if (typeof list === 'object' && list.length !== 4)
      throw new RangeError(`sprites with ${list.length} of 4 priorities or mixes`);
  for (const c of choices(o)) checkLayer(c);
}

// The layers the picture's pixels need. No two have a pixel in the same place. `lut` is the color memory as RGBA.
function spriteLayers(fb: SpriteBuffer, o: SpriteOptions, lut: Int32Array): SpriteLayer[] {
  const all = choices(o);
  // Which group each choice is in, numbered by its first choice.
  const group = all.map((c) => all.findIndex((d) => d.priority === c.priority && d.mix === c.mix));
  // Alike, every choice is in the first group, and the picture need not be read.
  const used = group.every((g) => g === 0) ? 1 : usedChoices(fb.pixels);
  const groups = [...new Set(group.filter((_, i) => used & (1 << i)))];
  return groups.map((g) => {
    // All bits for a choice in this group, none for the others.
    const mask = Int32Array.from(group, (v) => (v === g ? -1 : 0));
    return { options: all[g]!, line: lineOf(fb, lut, mask) };
  });
}

// Bit i is set when a pixel makes choice i; colors make choice 0.
function usedChoices(pixels: Uint16Array): number {
  let used = 0;
  for (let i = 0; i < pixels.length; i++) {
    const c = pixels[i]!;
    if (c) used |= 1 << (c & 0x8000 ? 0 : c >> 11);
  }
  return used;
}

function lineOf(fb: SpriteBuffer, lut: Int32Array, mask: Int32Array): SpriteLayer['line'] {
  const { width, pixels } = fb,
    rgba = rgbaTable(),
    first = mask[0]!;
  return (y, out) => {
    for (let x = 0, p = y * width; x < width; x++, p++) {
      // All bits for a color, none for a palette code; -c >> 31 has none for an empty pixel.
      const c = pixels[p]!,
        color = (c << 16) >> 31;
      out[x] =
        (rgba[c & 0x7fff]! & color & first) |
        (lut[c & 2047]! & ~color & mask[(c >> 11) & 15]! & (-c >> 31));
    }
  };
}

export { SpriteOptions, SpriteLayer, checkSprites, spriteLayers };
