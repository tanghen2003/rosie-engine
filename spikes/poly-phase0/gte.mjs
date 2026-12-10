// Phase 0 spike: GTE-style fixed-point geometry. Matrices and vectors are integers in 4.12
// (4096 = 1.0); angles are core's ANGLE_UNITS (4096 per turn), so fixedSin/fixedCos give
// 16.16 values that shift down by 4. Integer maths only: identical in every engine.
import { fixedSin, fixedCos } from '@rosie-engine/core';

const ONE = 4096;
const sin12 = (a) => fixedSin(a) >> 4;
const cos12 = (a) => fixedCos(a) >> 4;

// 3x3 matrix as a flat array of 9 integers (row major).
function rotation(ax, ay, az) {
  const [sx, cx, sy, cy, sz, cz] = [sin12(ax), cos12(ax), sin12(ay), cos12(ay), sin12(az), cos12(az)];
  const rx = [ONE, 0, 0, 0, cx, -sx, 0, sx, cx];
  const ry = [cy, 0, sy, 0, ONE, 0, -sy, 0, cy];
  const rz = [cz, -sz, 0, sz, cz, 0, 0, 0, ONE];
  return mul(rz, mul(ry, rx));
}

function mul(a, b) {
  const out = new Array(9);
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      out[r * 3 + c] =
        (a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]) >> 12;
  return out;
}

// Rotates and translates vertices (flat [x, y, z, ...] integers), then projects them with
// projection distance `h` around screen center (ox, oy). Out: [sx, sy, z] per vertex;
// z below `near` marks the vertex as clipped (sx, sy then meaningless).
function rotTransPers(m, t, verts, h, ox, oy, near, out) {
  for (let i = 0; i < verts.length; i += 3) {
    const x = verts[i],
      y = verts[i + 1],
      z = verts[i + 2];
    const vx = ((m[0] * x + m[1] * y + m[2] * z) >> 12) + t[0];
    const vy = ((m[3] * x + m[4] * y + m[5] * z) >> 12) + t[1];
    const vz = ((m[6] * x + m[7] * y + m[8] * z) >> 12) + t[2];
    const k = i;
    if (vz < near) {
      out[k] = 0;
      out[k + 1] = 0;
      out[k + 2] = -1;
      continue;
    }
    // Integer screen coordinates: this rounding is the PS1-style vertex wobble.
    out[k] = ox + Math.trunc((vx * h) / vz);
    out[k + 1] = oy + Math.trunc((vy * h) / vz);
    out[k + 2] = vz;
  }
  return out;
}

// Signed doubled area of a screen triangle; <= 0 faces away (counter-clockwise front).
const normalClip = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

export { ONE, rotation, mul, rotTransPers, normalClip };
