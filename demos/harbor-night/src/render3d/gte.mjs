// @ts-check
// Fixed-point geometry in the style of a 32-bit console's geometry coprocessor, from the
// Phase 0 spike. Matrices are 3x3 integers in 4.12 (4096 = 1.0), row major; angles are
// core's ANGLE_UNITS (4096 per turn). Integer maths only: identical in every engine.
import { fixedSin, fixedCos } from '@rosie-engine/core';

const ONE = 4096;
const sin12 = (/** @type {number} */ a) => fixedSin(a) >> 4;
const cos12 = (/** @type {number} */ a) => fixedCos(a) >> 4;

/** @param {number[]} a @param {number[]} b */
function mul(a, b) {
  const out = new Array(9);
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      out[r * 3 + c] = (a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]) >> 12;
  return out;
}

// Rotation about x, then y, then z.
/** @param {number} ax @param {number} ay @param {number} az */
function rotation(ax, ay, az) {
  const [sx, cx, sy, cy, sz, cz] = [
    sin12(ax),
    cos12(ax),
    sin12(ay),
    cos12(ay),
    sin12(az),
    cos12(az),
  ];
  const rx = [ONE, 0, 0, 0, cx, -sx, 0, sx, cx];
  const ry = [cy, 0, sy, 0, ONE, 0, -sy, 0, cy];
  const rz = [cz, -sz, 0, sz, cz, 0, 0, 0, ONE];
  return mul(rz, mul(ry, rx));
}

// m times (x, y, z), into out[o..o+2].
/** @param {number[]} m @param {number} x @param {number} y @param {number} z @param {number[]} out */
function apply(m, x, y, z, out, o = 0) {
  out[o] = (m[0] * x + m[1] * y + m[2] * z) >> 12;
  out[o + 1] = (m[3] * x + m[4] * y + m[5] * z) >> 12;
  out[o + 2] = (m[6] * x + m[7] * y + m[8] * z) >> 12;
  return out;
}

export { ONE, mul, rotation, apply, sin12, cos12 };
