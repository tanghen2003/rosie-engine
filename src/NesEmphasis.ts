// Greyscale and colour emphasis: the PPU mask bits that change every colour on screen.
//
// - Greyscale keeps only the brightness column of a colour index (index & 0x30), backdrop
//   included, as the hardware does.
// - Emphasis is three bits (bit 0 red, bit 1 green, bit 2 blue, in the NTSC order; PAL
//   swaps red and green): each set bit darkens the channels it does not name, so with two
//   or three bits set every channel is darkened.
// - A system palette of 512 colours (eight emphasis sets of 64, the layout of measured
//   .pal files) is used as is. With 64 colours, the other sets are derived: each channel
//   another set bit darkens is multiplied (once) by EMPHASIS_ATTENUATION / 256 (about
//   0.816). That is an approximation, not a measurement.
type Rgb = readonly number[];
type ColorMask = { greyscale?: boolean; emphasis?: number };

const EMPHASIS_ATTENUATION = 209;

// The colour index (0..63) the PPU puts out for a palette RAM value.
function maskedIndex(value: number, greyscale = false): number {
  return value & (greyscale ? 0x30 : 0x3f);
}

// One colour of emphasis set `emphasis` (0..7) derived from a 64-colour system palette.
function emphasise(rgb: Rgb, emphasis: number): Rgb {
  const e = emphasis & 7;
  if (!e) return rgb;
  // A channel is dimmed when any bit but its own is set (once, however many).
  const dim = (c: number, bit: number) => (e & ~bit ? (c * EMPHASIS_ATTENUATION) >> 8 : c);
  return [dim(rgb[0]!, 1), dim(rgb[1]!, 2), dim(rgb[2]!, 4)];
}

// The colour shown for a palette RAM value under a mask's greyscale and emphasis bits.
function maskedColor(system: readonly Rgb[], value: number, mask: ColorMask = {}): Rgb {
  const i = maskedIndex(value, mask.greyscale),
    e = (mask.emphasis ?? 0) & 7;
  if (system.length >= 512) return system[e * 64 + i]!;
  return emphasise(system[i]!, e);
}

// A 512-colour system palette (eight emphasis sets) derived from a 64-colour one.
function withEmphasis(system: readonly Rgb[]): Rgb[] {
  if (system.length < 64) throw new RangeError('system palette needs 64 colors');
  const out: Rgb[] = [];
  for (let e = 0; e < 8; e++) for (let i = 0; i < 64; i++) out.push(emphasise(system[i]!, e));
  return out;
}

export { ColorMask, EMPHASIS_ATTENUATION, maskedIndex, maskedColor, withEmphasis };
