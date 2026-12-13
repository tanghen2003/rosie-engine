// Fixed-point geometry in the style of a 32-bit console's geometry coprocessor. Matrices
// are 3x3 integers in 4.12 (ONE = 4096 is 1.0), row major; angles are core's ANGLE_UNITS
// (4096 per turn). Integer maths only, so every engine gives the same results.
import { fixedCos, fixedSin } from '@rosie-engine/core';

const ONE = 4096;

// A 3x3 matrix in 4.12, row major: [m00, m01, m02, m10, ...].
type Mat3 = readonly number[];
type Vec3 = [number, number, number];

// Sine and cosine in 4.12.
const sin12 = (angle: number): number => fixedSin(angle) >> 4;
const cos12 = (angle: number): number => fixedCos(angle) >> 4;

// a times b.
function mul(a: Mat3, b: Mat3): number[] {
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      out[r * 3 + c] =
        (a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!) >> 12;
  return out;
}

// Rotation about x, then y, then z (angles in ANGLE_UNITS).
function rotation(ax: number, ay: number, az: number): number[] {
  const sx = sin12(ax),
    cx = cos12(ax),
    sy = sin12(ay),
    cy = cos12(ay),
    sz = sin12(az),
    cz = cos12(az);
  const rx = [ONE, 0, 0, 0, cx, -sx, 0, sx, cx];
  const ry = [cy, 0, sy, 0, ONE, 0, -sy, 0, cy];
  const rz = [cz, -sz, 0, sz, cz, 0, 0, 0, ONE];
  return mul(rz, mul(ry, rx));
}

// m times the vector (x, y, z), written into out (a new vector by default).
function apply(m: Mat3, x: number, y: number, z: number, out: Vec3 = [0, 0, 0]): Vec3 {
  out[0] = (m[0]! * x + m[1]! * y + m[2]! * z) >> 12;
  out[1] = (m[3]! * x + m[4]! * y + m[5]! * z) >> 12;
  out[2] = (m[6]! * x + m[7]! * y + m[8]! * z) >> 12;
  return out;
}

export { ONE, Mat3, Vec3, sin12, cos12, mul, rotation, apply };
