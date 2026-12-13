// The perspective divide the way the era's geometry coprocessor did it, for
// RendererOptions.divide 'table': not an exact quotient but a reciprocal looked up in a
// small table and refined twice (Newton's method), then multiplied. The result is off from
// the exact quotient by a unit or so in the last place, which moves some corners by a
// pixel; and when a point is nearer than half the focal length the quotient saturates
// (at just under 2.0), squashing what is very close toward the middle of the picture.
//
// The table is built from its formula when this module loads: 257 entries, the
// reciprocal of 1 + i / 256 in 1.8 fixed point, less one. Integer maths only.
const RECIPROCALS = Uint16Array.from({ length: 257 }, (_, i) =>
  Math.max(0, ((Math.trunc(0x40000 / (i + 0x100)) + 1) >> 1) - 0x101),
);
// The largest quotient (1.16 fixed point): just under 2.0.
const DIVIDE_MAX = 0x1ffff;

// h / z in 1.16 fixed point (65536 is 1.0), for h >= 0 and z >= 1; z above 65535 counts
// as 65535 (the depth register's width). DIVIDE_MAX when h >= 2z.
function divideTable(h: number, z: number): number {
  z = Math.min(z, 0xffff);
  if (h >= 2 * z) return DIVIDE_MAX;
  const s = Math.clz32(z) - 16, // shifts z up to 0x8000..0xffff
    n = h * (1 << s),
    d = z << s;
  const u = RECIPROCALS[(d - 0x7fc0) >> 7]! + 0x101;
  const e = (0x2000080 - d * u) >> 8,
    r = (0x80 + e * u) >> 8; // 1 / d, refined twice
  return Math.min(DIVIDE_MAX, Math.floor((n * r + 0x8000) / 65536));
}

export { divideTable, DIVIDE_MAX };
