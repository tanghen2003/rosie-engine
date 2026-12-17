// The colors of a face's corners: the material's (or each corner's) color times the light,
// then fog by depth. Light is ambient plus up to three directional lights, each scaled by
// how squarely it hits (n . L); it is worked out once per face from the face normal, or
// once per corner when the geometry has corner normals (smooth shading).
import { isqrt } from '@rosie-engine/core';
import { Mat3 } from './PolyMath.js';
import { Color, Material } from './Object3D.js';
import { Face, Geometry } from './Geometry.js';
import { MAX_LIGHTS, Scene } from './Scene.js';

const FULL: Color = [128, 128, 128];
const clamp8 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

// A vector scaled to length 4096 (4.12); the zero vector stays zero.
function unit(v: readonly number[]): number[] {
  const [x = 0, y = 0, z = 0] = v;
  const len = isqrt(x * x + y * y + z * z);
  return len
    ? [Math.trunc((x * 4096) / len), Math.trunc((y * 4096) / len), Math.trunc((z * 4096) / len)]
    : [0, 0, 0];
}

// A unit normal turned by a world matrix.
function turn(m: Mat3, v: readonly number[]): number[] {
  const n = unit(v);
  return [
    (m[0]! * n[0]! + m[1]! * n[1]! + m[2]! * n[2]!) >> 12,
    (m[3]! * n[0]! + m[4]! * n[1]! + m[5]! * n[2]!) >> 12,
    (m[6]! * n[0]! + m[7]! * n[1]! + m[8]! * n[2]!) >> 12,
  ];
}

// The scene's lights for one render: unit directions and colors.
type Lights = { ambient: Color; dirs: number[][]; colors: Color[] };

function sceneLights(scene: Scene): Lights {
  if (scene.lights.length > MAX_LIGHTS)
    throw new RangeError(`${scene.lights.length} lights, at most ${MAX_LIGHTS}`);
  return {
    ambient: scene.ambient,
    dirs: scene.lights.map((l) => unit(l.direction)),
    colors: scene.lights.map((l) => l.color),
  };
}

// The light falling on a surface with world normal n.
function shade(L: Lights, n: readonly number[]): number[] {
  const s = [L.ambient[0]!, L.ambient[1]!, L.ambient[2]!];
  L.dirs.forEach((d, k) => {
    const h = Math.max(0, (n[0]! * d[0]! + n[1]! * d[1]! + n[2]! * d[2]!) >> 12),
      c = L.colors[k]!;
    for (let i = 0; i < 3; i++) s[i]! += (h * c[i]!) >> 12;
  });
  return s;
}

// A corner's color and the fog color to add after texturing ('mix' fog on a textured face).
type CornerColor = { c: number[]; fog: number[] | null };

// The corner colors of face f (corner depths z), given its turned face normal wn. A textured
// face's color scales its texture.
function faceColors(
  mat: Material,
  geo: Geometry,
  m: Mat3,
  f: Face,
  wn: readonly number[],
  z: readonly number[],
  scene: Scene,
  L: Lights,
  textured = !!mat.map,
): CornerColor[] {
  if (mat.blending && !textured && !mat.vertexColors)
    return z.map(() => ({ c: [...(mat.color ?? FULL)], fog: null }));
  const lit = mat.lit !== false;
  const faceShade = lit ? shade(L, wn) : FULL;
  const fog = lit && mat.fog !== false ? scene.fog : null;
  return f.idx.map((vi, k) => {
    const base = (mat.vertexColors && f.colors?.[k]) || mat.color || FULL;
    const sh = lit && geo.normals ? shade(L, turn(m, geo.normals[vi]!)) : faceShade;
    let c = [0, 1, 2].map((i) => clamp8((base[i]! * sh[i]!) >> 7));
    if (!fog) return { c, fog: null };
    const s = Math.min(
      256,
      Math.max(0, Math.trunc(((z[k]! - fog.near) * 256) / Math.max(1, fog.far - fog.near))),
    );
    if (!textured) return { c: c.map((v, i) => v + (((fog.color[i]! - v) * s) >> 8)), fog: null };
    c = c.map((v) => (v * (256 - s)) >> 8);
    return { c, fog: fog.mode === 'mix' ? fog.color.map((v) => (v * s) >> 8) : null };
  });
}

// A billboard's color at depth z: its material color, darkened by fog (or mixed with it)
// unless the material has fog: false.
function billboardColor(mat: Material, z: number, scene: Scene): CornerColor {
  const c = [...(mat.color ?? FULL)],
    fog = mat.fog === false ? null : scene.fog;
  if (!fog) return { c, fog: null };
  const s = Math.min(
    256,
    Math.max(0, Math.trunc(((z - fog.near) * 256) / Math.max(1, fog.far - fog.near))),
  );
  return {
    c: c.map((v) => (v * (256 - s)) >> 8),
    fog: fog.mode === 'mix' ? fog.color.map((v) => (v * s) >> 8) : null,
  };
}

export { FULL, unit, turn, Lights, sceneLights, shade, CornerColor, faceColors, billboardColor };
