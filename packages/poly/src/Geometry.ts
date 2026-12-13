// Shapes as corner positions and faces. A face is three or four corners (indexes into
// `positions`, in order round the face), an outward normal (any length; used to cull faces
// that point away and to light them), texture coordinates for its corners and, for
// meshes with vertexColors, a color per corner. `normals`, if given, holds one normal per
// corner position: the renderer then lights each corner (smooth, gouraud) instead of each
// face. Builders make the usual shapes; a game can also fill a Geometry itself (water
// whose corners move every frame).
import { fixedVector, isqrt } from '@rosie-engine/core';

type Color = readonly number[];
type Face = {
  idx: readonly number[];
  normal: readonly number[];
  uv?: readonly number[]; // u, v per corner
  colors?: readonly Color[]; // one per corner
};

class Geometry {
  constructor(
    public positions: number[][],
    public faces: Face[],
    public normals: number[][] | null = null,
  ) {
    if (normals && normals.length !== positions.length)
      throw new RangeError(`${normals.length} normals for ${positions.length} corners`);
    for (const [k, f] of faces.entries()) {
      if (f.idx.length !== 3 && f.idx.length !== 4)
        throw new RangeError(`face ${k} has ${f.idx.length} corners`);
      if (f.idx.some((i) => !Number.isInteger(i) || i < 0 || i >= positions.length))
        throw new RangeError(`face ${k} names a corner that is not there`);
    }
  }

  // This geometry's faces and another's, as one geometry.
  merge(other: Geometry): Geometry {
    const base = this.positions.length;
    return new Geometry(
      [...this.positions, ...other.positions],
      [...this.faces, ...other.faces.map((f) => ({ ...f, idx: f.idx.map((i) => i + base) }))],
      this.normals && other.normals ? [...this.normals, ...other.normals] : null,
    );
  }
}

// A vector scaled to length 4096; the zero vector stays zero.
function unit(v: readonly number[]): number[] {
  const [x = 0, y = 0, z = 0] = v;
  const len = isqrt(x * x + y * y + z * z);
  return len ? [x, y, z].map((c) => Math.trunc((c * 4096) / len)) : [0, 0, 0];
}

// The same geometry with a normal per corner: the average of the faces that use it, so
// shared corners light smoothly.
function computeVertexNormals(g: Geometry): Geometry {
  const sum = g.positions.map(() => [0, 0, 0]);
  for (const f of g.faces) {
    const n = unit(f.normal);
    for (const i of f.idx) for (let c = 0; c < 3; c++) sum[i]![c]! += n[c]!;
  }
  return new Geometry(g.positions, g.faces, sum.map(unit));
}

type BoxSide = 'top' | 'bottom' | 'north' | 'south' | 'east' | 'west';
type BoxOptions = {
  // Where y = 0 is: 'bottom' stands the box on it (the default), 'top' hangs the box from
  // it (limbs from a joint), 'center' puts it in the middle.
  origin?: 'bottom' | 'top' | 'center';
  sides?: readonly BoxSide[]; // which faces to make (default all six)
  uv?: Partial<Record<BoxSide, readonly number[]>>; // per face, u, v for its four corners
};

const NORMALS: Record<BoxSide, number[]> = {
  top: [0, -1, 0],
  bottom: [0, 1, 0],
  north: [0, 0, 1],
  south: [0, 0, -1],
  east: [1, 0, 0],
  west: [-1, 0, 0],
};

// Corner numbers of each face, in order: top from its north-west corner, the sides from
// the top edge's left end as seen from outside. Corners: 0-3 the top (NW, NE, SE, SW),
// 4-7 the bottom in the same order.
const SIDES: Record<BoxSide, number[]> = {
  top: [0, 1, 2, 3],
  bottom: [7, 6, 5, 4],
  south: [3, 2, 6, 7],
  east: [2, 1, 5, 6],
  west: [0, 3, 7, 4],
  north: [1, 0, 4, 5],
};

// A box w wide (x), h tall (y) and d deep (z), centered on x and z.
function boxGeometry(w: number, h: number, d: number, o: BoxOptions = {}): Geometry {
  const origin = o.origin ?? 'bottom';
  const top = origin === 'bottom' ? -h : origin === 'top' ? 0 : -(h >> 1),
    bottom = top + h,
    x0 = -(w >> 1),
    x1 = x0 + w,
    zs = -(d >> 1),
    zn = zs + d;
  const positions = [top, bottom].flatMap((y) => [
    [x0, y, zn],
    [x1, y, zn],
    [x1, y, zs],
    [x0, y, zs],
  ]);
  const sides = o.sides ?? (Object.keys(SIDES) as BoxSide[]);
  const faces = sides.map((s) => {
    const uv = o.uv?.[s];
    return uv ? { idx: SIDES[s], normal: NORMALS[s], uv } : { idx: SIDES[s], normal: NORMALS[s] };
  });
  return new Geometry(positions, faces);
}

// A flat w x d rectangle on y = 0 facing up, centered; uv runs 0..u across and 0..v down.
function planeGeometry(w: number, d: number, u = 0, v = 0): Geometry {
  const x0 = -(w >> 1),
    zs = -(d >> 1);
  return new Geometry(
    [
      [x0, 0, zs + d],
      [x0 + w, 0, zs + d],
      [x0 + w, 0, zs],
      [x0, 0, zs],
    ],
    [{ idx: [0, 1, 2, 3], normal: [0, -1, 0], uv: [0, 0, u, 0, u, v, 0, v] }],
  );
}

// Triangles on y = 0 from an apex to each neighbouring pair of points ([x, z] in world
// units), facing up: sight cones, beams.
function fanGeometry(apex: readonly number[], points: readonly (readonly number[])[]): Geometry {
  const positions = [[apex[0]!, 0, apex[1]!], ...points.map(([x = 0, z = 0]) => [x, 0, z])];
  const faces: Face[] = [];
  for (let k = 1; k < points.length; k++) faces.push({ idx: [0, k + 1, k], normal: [0, -1, 0] });
  return new Geometry(positions, faces);
}

// A disc of radius r on y = 0, as a fan of n triangles: light spots, shadows.
function discGeometry(r: number, n = 12): Geometry {
  if (!Number.isInteger(n) || n < 3) throw new RangeError(`disc of ${n} triangles`);
  const ring: number[][] = [];
  for (let k = n; k >= 0; k--) {
    const [x, z] = fixedVector(Math.trunc((4096 * k) / n), r);
    ring.push([x, z]);
  }
  return fanGeometry([0, 0], ring);
}

type RoundOptions = { origin?: 'bottom' | 'center'; uvScale?: number };

// A cylinder of radius r and height h standing on y = 0 (or centered), its side made of
// n faces with smooth normals and its top a fan; uv wraps uvScale texels round the side.
function cylinderGeometry(r: number, h: number, n = 8, o: RoundOptions = {}): Geometry {
  if (!Number.isInteger(n) || n < 3) throw new RangeError(`cylinder of ${n} sides`);
  const top = o.origin === 'center' ? -(h >> 1) : -h,
    bottom = top + h,
    s = o.uvScale ?? 64;
  const ring = Array.from({ length: n + 1 }, (_, k) => fixedVector(Math.trunc((4096 * k) / n), r));
  const positions: number[][] = [],
    normals: number[][] = [],
    faces: Face[] = [];
  ring.forEach(([x, z]) => {
    positions.push([x, top, z], [x, bottom, z]);
    normals.push([x, 0, z], [x, 0, z]);
  });
  for (let k = 0; k < n; k++) {
    const [mx, mz] = fixedVector(Math.trunc((4096 * (2 * k + 1)) / (2 * n)), 64);
    const u0 = Math.trunc((s * k) / n),
      u1 = Math.trunc((s * (k + 1)) / n);
    faces.push({
      idx: [2 * k + 2, 2 * k, 2 * k + 1, 2 * k + 3],
      normal: [mx, 0, mz],
      uv: [u1, 0, u0, 0, u0, s, u1, s],
    });
  }
  const c = positions.length;
  positions.push([0, top, 0]);
  normals.push([0, -1, 0]);
  ring.forEach(([x, z]) => (positions.push([x, top, z]), normals.push([0, -1, 0])));
  for (let k = 0; k < n; k++) faces.push({ idx: [c, c + 1 + k, c + 2 + k], normal: [0, -1, 0] });
  return new Geometry(positions, faces, normals);
}

// A sphere of radius r centered on its origin (or standing on y = 0), w faces round and h
// from pole to pole, with smooth normals; uv wraps uvScale texels round and down.
function sphereGeometry(r: number, w = 8, h = 6, o: RoundOptions = {}): Geometry {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 3 || h < 2)
    throw new RangeError(`sphere of ${w}x${h} faces`);
  const lift = o.origin === 'bottom' ? -r : 0,
    s = o.uvScale ?? 64;
  const positions: number[][] = [],
    faces: Face[] = [];
  for (let j = 0; j <= h; j++) {
    const [cy, rr] = fixedVector(Math.trunc((2048 * j) / h), r);
    for (let k = 0; k <= w; k++) {
      const [x, z] = fixedVector(Math.trunc((4096 * k) / w), rr);
      positions.push([x, lift - cy, z]);
    }
  }
  const at = (j: number, k: number) => j * (w + 1) + k;
  for (let j = 0; j < h; j++)
    for (let k = 0; k < w; k++) {
      const idx = [at(j, k + 1), at(j, k), at(j + 1, k), at(j + 1, k + 1)];
      const normal = [0, 1, 2].map((c) =>
        idx.reduce((t, i) => t + positions[i]![c]! - (c === 1 ? lift : 0), 0),
      );
      const u0 = Math.trunc((s * k) / w),
        u1 = Math.trunc((s * (k + 1)) / w),
        v0 = Math.trunc((s * j) / h),
        v1 = Math.trunc((s * (j + 1)) / h);
      faces.push({ idx, normal, uv: [u1, v0, u0, v0, u0, v1, u1, v1] });
    }
  return new Geometry(
    positions,
    faces,
    positions.map(([x = 0, y = 0, z = 0]) => [x, y - lift, z]),
  );
}

export {
  Geometry,
  computeVertexNormals,
  cylinderGeometry,
  sphereGeometry,
  RoundOptions,
  Face,
  BoxSide,
  BoxOptions,
  boxGeometry,
  planeGeometry,
  fanGeometry,
  discGeometry,
};
