// What the renderer does with faces that reach in front of the near plane, and with large
// faces: corners in view space carry their colors and texture coordinates, so a face can
// be cut (clip) or split into four (subdivide) before it is projected.
// - 'drop' (the default): a face with any corner nearer than `near` is not drawn;
// - 'clip': the face is cut along the near plane (not what the consoles did, but exact);
// - 'subdivide': a face that crosses the plane, or is larger on the picture than
//   `subdivideSize` pixels, is split into four, up to `subdivideLevels` times; pieces
//   still in front of the plane are dropped. Splitting also tames the affine texture swim.

// A corner in view space with what it carries.
type ViewCorner = {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  u: number;
  v: number;
  fr: number;
  fg: number;
  fb: number;
};

const KEYS = ['x', 'y', 'z', 'r', 'g', 'b', 'u', 'v', 'fr', 'fg', 'fb'] as const;

// The corner at t / d of the way from p to q.
function lerp(p: ViewCorner, q: ViewCorner, t: number, d: number): ViewCorner {
  const o = { ...p };
  for (const k of KEYS) o[k] = p[k] + Math.trunc(((q[k] - p[k]) * t) / d);
  return o;
}

const mid = (p: ViewCorner, q: ViewCorner) => lerp(p, q, 1, 2);

// The part of a polygon at depth near or farther (Sutherland-Hodgman on one plane).
function clipNear(poly: readonly ViewCorner[], near: number): ViewCorner[] {
  const out: ViewCorner[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!,
      q = poly[(i + 1) % poly.length]!;
    const pin = p.z >= near,
      qin = q.z >= near;
    if (pin) out.push(p);
    if (pin !== qin) {
      const c = lerp(p, q, near - p.z, q.z - p.z);
      c.z = near;
      out.push(c);
    }
  }
  return out;
}

// A triangle or a quad split in four by its edge midpoints (and center, for a quad).
function split(f: readonly ViewCorner[]): ViewCorner[][] {
  if (f.length === 3) {
    const [a, b, c] = f as [ViewCorner, ViewCorner, ViewCorner];
    const ab = mid(a, b),
      bc = mid(b, c),
      ca = mid(c, a);
    return [
      [a, ab, ca],
      [ab, b, bc],
      [ca, bc, c],
      [ab, bc, ca],
    ];
  }
  const [a, b, c, d] = f as [ViewCorner, ViewCorner, ViewCorner, ViewCorner];
  const ab = mid(a, b),
    bc = mid(b, c),
    cd = mid(c, d),
    da = mid(d, a),
    m = mid(ab, cd);
  return [
    [a, ab, m, da],
    [ab, b, bc, m],
    [m, bc, c, cd],
    [da, m, cd, d],
  ];
}

export { ViewCorner, clipNear, split };
