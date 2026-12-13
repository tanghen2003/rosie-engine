// Shapes as corner positions and faces. A face is three or four corners (indexes into
// `positions`, in order round the face), an outward normal (any length; used to cull faces
// that point away and to light them), texture coordinates for its corners and, for
// meshes with vertexColors, a color per corner. Builders make the usual shapes; a game
// can also fill a Geometry itself (water whose corners move every frame).
import { fixedVector } from '@rosie-engine/core';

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
  ) {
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
    );
  }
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

export {
  Geometry,
  Face,
  BoxSide,
  BoxOptions,
  boxGeometry,
  planeGeometry,
  fanGeometry,
  discGeometry,
};
