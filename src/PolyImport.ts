// Turning ordinary assets into poly data, at build time or load time:
// - parseObj: a Wavefront OBJ model (v, vt, vn, f lines) into an integer Geometry, scaled
//   and rounded; faces of more than four corners are split into a fan, normals come from
//   the vn lines or are worked out from the corners;
// - quantizeTexture: RGBA pixels (from any image decoder) into a 16- or 256-color texture
//   or a direct-color one. Colors are reduced to 15 bits, the most used are kept and the
//   rest take the nearest kept color; pixels with alpha below 128 are transparent.
// Both are deterministic: the same input always gives the same output.
import { Face, Geometry } from './Geometry.js';
import { PolyTexture } from './PolyTypes.js';
import { directTexture, polyTexture } from './PolyRaster.js';

type ObjOptions = {
  scale?: number; // model units to world units (default 1)
  flipY?: boolean; // OBJ is y up, poly is y down (default true)
  uvSize?: number; // texels across the texture, for vt (default 64)
};

// Rounds to a whole number, never -0.
const rnd = (n: number) => Math.round(n) + 0;

const cross = (a: number[], b: number[], c: number[]) => {
  const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!],
    v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
  return [
    u[1]! * v[2]! - u[2]! * v[1]!,
    u[2]! * v[0]! - u[0]! * v[2]!,
    u[0]! * v[1]! - u[1]! * v[0]!,
  ];
};

function parseObj(text: string, o: ObjOptions = {}): Geometry {
  const s = o.scale ?? 1,
    fy = o.flipY === false ? 1 : -1,
    uvs = o.uvSize ?? 64;
  const v: number[][] = [],
    vt: number[][] = [],
    vn: number[][] = [],
    faces: Face[] = [];
  for (const [n, raw] of text.split('\n').entries()) {
    const [kind, ...a] = raw.trim().split(/\s+/);
    const num = a.map(Number);
    if (kind === 'v') v.push([rnd(num[0]! * s), rnd(num[1]! * s * fy), rnd(num[2]! * s)]);
    else if (kind === 'vt') vt.push([rnd(num[0]! * uvs), rnd((1 - num[1]!) * uvs)]);
    else if (kind === 'vn')
      vn.push([rnd(num[0]! * 4096), rnd(num[1]! * 4096 * fy), rnd(num[2]! * 4096)]);
    else if (kind === 'f') {
      const refs = a.map((r) => r.split('/').map((x) => (x ? Number(x) - 1 : -1)));
      if (refs.length < 3 || refs.some((r) => !(r[0]! >= 0 && r[0]! < v.length)))
        throw new RangeError(`obj line ${n + 1}: a face needs three corners that are there`);
      for (let k = 1; k + 1 < refs.length; k += refs.length === 4 ? 3 : 1)
        faces.push(
          objFace(refs.length === 4 ? refs : [refs[0]!, refs[k]!, refs[k + 1]!], v, vt, vn, fy),
        );
    }
  }
  return new Geometry(v, faces);
}

// One face from OBJ corner references [v, vt, vn]. OBJ winds counterclockwise; with y
// flipped the corners are reversed so the winding still matches the normal (worked out
// from the corners when the vn lines are missing).
function objFace(
  refs: number[][],
  v: number[][],
  vt: number[][],
  vn: number[][],
  fy: number,
): Face {
  const r = fy < 0 ? [...refs].reverse() : refs;
  const idx = r.map((x) => x[0]!);
  const ns = r.map((x) => vn[x[2]!]).filter((n): n is number[] => !!n);
  const normal =
    ns.length === r.length
      ? [0, 1, 2].map((c) => ns.reduce((t, n) => t + n[c]!, 0))
      : cross(v[idx[0]!]!, v[idx[1]!]!, v[idx[2]!]!);
  const face: Face = { idx, normal };
  if (r.every((x) => vt[x[1]!])) face.uv = r.flatMap((x) => vt[x[1]!]!);
  return face;
}

type QuantizeOptions = { colors?: 15 | 255 | 'direct' };

// A texture from w x h RGBA pixels.
function quantizeTexture(
  w: number,
  h: number,
  rgba: Uint8Array,
  o: QuantizeOptions = {},
): PolyTexture {
  if (rgba.length !== w * h * 4) throw new RangeError(`${rgba.length} bytes for ${w}x${h} pixels`);
  const c15 = new Int32Array(w * h);
  for (let i = 0; i < w * h; i++)
    c15[i] =
      rgba[i * 4 + 3]! < 128
        ? -1
        : (rgba[i * 4]! >> 3) | ((rgba[i * 4 + 1]! >> 3) << 5) | ((rgba[i * 4 + 2]! >> 3) << 10);
  if (o.colors === 'direct')
    return directTexture(
      w,
      h,
      Uint16Array.from(c15, (c) => (c < 0 ? 0 : c || 1)),
    );
  const max = o.colors ?? 15,
    count = new Map<number, number>();
  for (const c of c15) if (c >= 0) count.set(c, (count.get(c) ?? 0) + 1);
  const kept = [...count]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, max)
    .map(([c]) => c);
  const index = new Map<number, number>();
  const nearest = (c: number) => {
    let best = 0,
      bd = Infinity;
    kept.forEach((k, i) => {
      const dr = (c & 31) - (k & 31),
        dg = ((c >> 5) & 31) - ((k >> 5) & 31),
        db = (c >> 10) - (k >> 10),
        d = dr * dr + dg * dg + db * db;
      if (d < bd) [best, bd] = [i, d];
    });
    return best + 1;
  };
  const texels = Uint8Array.from(c15, (c) => {
    if (c < 0) return 0;
    if (!index.has(c)) index.set(c, nearest(c));
    return index.get(c)!;
  });
  const colors = kept.map((c) => [(c & 31) << 3, ((c >> 5) & 31) << 3, (c >> 10) << 3]);
  return polyTexture(w, h, texels, colors);
}

export { parseObj, ObjOptions, quantizeTexture, QuantizeOptions };
