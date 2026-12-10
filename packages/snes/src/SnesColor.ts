// SNES colors: 15-bit BGR555 words, as CGRAM stores them.
//
//   bit 0-4 red, 5-9 green, 10-14 blue (bit 15 unused)
//
// Games usually author colors as 8-bit RGB; `rgb15` keeps the top 5 bits of each channel,
// so values that are multiples of 8 survive exactly. `rgb24` expands back the way the
// renderer does (c << 3 | c >> 2), so pure white stays 255.

type Rgb = readonly number[];

function channel5(v: number): number {
  if (!Number.isFinite(v)) throw new RangeError(`color channel ${v}`);
  return Math.min(31, Math.max(0, Math.trunc(v) >> 3));
}

// 8-bit channels → BGR555.
function rgb15(r: number, g: number, b: number): number {
  return channel5(r) | (channel5(g) << 5) | (channel5(b) << 10);
}

// One [r, g, b] (8-bit) → BGR555.
function toRgb15(rgb: Rgb): number {
  return rgb15(rgb[0] ?? 0, rgb[1] ?? 0, rgb[2] ?? 0);
}

// 5-bit channel → 8-bit, as displayed.
function expand5(c: number): number {
  return ((c & 31) << 3) | ((c & 31) >> 2);
}

// BGR555 → [r, g, b] (8-bit).
function rgb24(color: number): [number, number, number] {
  return [expand5(color), expand5(color >> 5), expand5(color >> 10)];
}

// Linear blend of two BGR555 colors, `t` of 0..16 (0 = a, 16 = b). Integer maths, so it
// can be used in simulation code for fades and palette cycling.
function mixRgb15(a: number, b: number, t: number): number {
  const k = Math.min(16, Math.max(0, Math.trunc(t)));
  let out = 0;
  for (let shift = 0; shift <= 10; shift += 5) {
    const ca = (a >> shift) & 31,
      cb = (b >> shift) & 31;
    out |= (((ca * (16 - k) + cb * k + 8) >> 4) & 31) << shift;
  }
  return out;
}

export { rgb15, toRgb15, rgb24, expand5, mixRgb15 };
