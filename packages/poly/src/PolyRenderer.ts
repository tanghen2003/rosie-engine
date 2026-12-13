// Draws a Scene through a Camera into a Framebuffer15, the way a 32-bit console would:
// - every corner is turned and moved in 4.12 integers and projected to whole pixels (the
//   vertex wobble of the era);
// - a face is dropped when it points away from the eye (unless double-sided), when any
//   corner is nearer than the camera's `near` (no clipping) or when it is off the picture;
// - faces are lit once from their normal (ambient plus one directional light), fogged per
//   corner by depth, and drawn flat, gouraud or texture-shaded;
// - ground meshes are drawn first in scene order; every other face goes into an ordering
//   table by its average depth and is drawn far to near. There is no depth buffer.
import { fixedAtan2, isqrt } from '@rosie-engine/core';
import { Mat3, mul, rotation } from './PolyMath.js';
import { Framebuffer15 } from './Framebuffer15.js';
import { OrderingTable } from './OrderingTable.js';
import { PolyMode, PolyTexture, PolyVertex, triangle } from './PolyRaster.js';
import { Color, Mesh, Object3D } from './Object3D.js';
import { Face } from './Geometry.js';
import { Camera, Scene } from './Scene.js';

type Prim = [mode: PolyMode, a: PolyVertex, b: PolyVertex, c: PolyVertex, tex?: PolyTexture];
// A point in view space and on the picture; z < 0 marks one nearer than `near`.
type ScreenPoint = { x: number; y: number; z: number };
type RendererOptions = { buckets?: number; zShift?: number };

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

class PolyRenderer {
  readonly ot: OrderingTable<Prim>;
  private readonly ground: Prim[] = [];
  // Faces looked at and faces drawn in the last render.
  faces = 0;
  drawn = 0;
  private view: Mat3 = rotation(0, 0, 0);
  private readonly eye = [0, 0, 0];
  private width = 320;
  private height = 240;
  private focal = 256;
  private near = 32;

  constructor(o: RendererOptions = {}) {
    this.ot = new OrderingTable(o.buckets ?? 1024, o.zShift ?? 2);
  }

  // Aims at the camera for a picture of width x height (render does this itself).
  setCamera(camera: Camera, width: number, height: number): void {
    const p = camera.position,
      t = camera.target;
    const dx = t.x - p.x,
      dy = t.y - p.y,
      dz = t.z - p.z;
    const yaw = fixedAtan2(dx, dz),
      pitch = fixedAtan2(dy, isqrt(dx * dx + dz * dz));
    this.view = mul(rotation(pitch, 0, 0), rotation(0, -yaw, 0));
    [this.eye[0], this.eye[1], this.eye[2]] = [p.x, p.y, p.z];
    [this.width, this.height, this.focal, this.near] = [width, height, camera.focal, camera.near];
  }

  // Where a world point lands on the picture of the last camera set; z < 0 when nearer than
  // `near`. For things drawn over the picture (bars over heads, labels).
  project(x: number, y: number, z: number): ScreenPoint {
    const m = this.view,
      e = this.eye;
    const ex = x - e[0]!,
      ey = y - e[1]!,
      ez = z - e[2]!;
    const vz = (m[6]! * ex + m[7]! * ey + m[8]! * ez) >> 12;
    if (vz < this.near) return { x: 0, y: 0, z: -1 };
    const vx = (m[0]! * ex + m[1]! * ey + m[2]! * ez) >> 12,
      vy = (m[3]! * ex + m[4]! * ey + m[5]! * ez) >> 12;
    return {
      x: (this.width >> 1) + Math.trunc((vx * this.focal) / vz),
      y: (this.height >> 1) + Math.trunc((vy * this.focal) / vz),
      z: vz,
    };
  }

  render(scene: Scene, camera: Camera, fb: Framebuffer15): void {
    this.setCamera(camera, fb.width, fb.height);
    if (scene.background !== null) fb.clear(scene.background);
    scene.updateWorld();
    this.ot.clear();
    this.ground.length = 0;
    this.faces = this.drawn = 0;
    const light = scene.light ? unit(scene.light.direction) : null;
    const walk = (o: Object3D): void => {
      if (!o.visible) return;
      if (o instanceof Mesh) this.addMesh(o, scene, light);
      for (const c of o.children) walk(c);
    };
    walk(scene);
    for (const [mode, a, b, c, tex] of this.ground) triangle(fb, mode, a, b, c, tex);
    this.ot.draw(([mode, a, b, c, tex]) => triangle(fb, mode, a, b, c, tex));
  }

  // Turns, projects, culls, lights and files every face of one mesh.
  private addMesh(mesh: Mesh, scene: Scene, light: number[] | null): void {
    const m = mesh.matrixWorld,
      t = mesh.positionWorld;
    const world = mesh.geometry.positions.map(([x = 0, y = 0, z = 0]) => [
      ((m[0]! * x + m[1]! * y + m[2]! * z) >> 12) + t[0]!,
      ((m[3]! * x + m[4]! * y + m[5]! * z) >> 12) + t[1]!,
      ((m[6]! * x + m[7]! * y + m[8]! * z) >> 12) + t[2]!,
    ]);
    const screen = world.map((w) => this.project(w[0]!, w[1]!, w[2]!));
    for (const f of mesh.geometry.faces) {
      this.faces++;
      const n = unit(f.normal),
        wn = [
          m[0]! * n[0]! + m[1]! * n[1]! + m[2]! * n[2]!,
          m[3]! * n[0]! + m[4]! * n[1]! + m[5]! * n[2]!,
          m[6]! * n[0]! + m[7]! * n[1]! + m[8]! * n[2]!,
        ].map((v) => v >> 12);
      const mat = mesh.material;
      if (!mat.doubleSided && !mat.blending && !this.facesEye(wn, world[f.idx[0]!]!)) continue;
      const pts = f.idx.map((i) => screen[i]!);
      if (!this.onPicture(pts)) continue;
      this.file(mesh, f, pts, this.colors(mesh, f, wn, pts, scene, light));
      this.drawn++;
    }
  }

  // Whether a face with world normal n through point p faces the eye.
  private facesEye(n: readonly number[], p: readonly number[]): boolean {
    const e = this.eye;
    return n[0]! * (e[0]! - p[0]!) + n[1]! * (e[1]! - p[1]!) + n[2]! * (e[2]! - p[2]!) > 0;
  }

  private onPicture(v: readonly ScreenPoint[]): boolean {
    const W = this.width,
      H = this.height;
    if (v.some((q) => q.z < 0)) return false;
    if (v.every((q) => q.x < 0) || v.every((q) => q.x >= W)) return false;
    return !(v.every((q) => q.y < 0) || v.every((q) => q.y >= H));
  }

  // The color of each corner: the material's (or the corner's) color times the face's
  // light, then fog by the corner's depth.
  private colors(
    mesh: Mesh,
    f: Face,
    n: readonly number[],
    pts: readonly ScreenPoint[],
    scene: Scene,
    light: number[] | null,
  ): Color[] {
    const mat = mesh.material;
    if (mat.blending) return pts.map(() => mat.color ?? FULL);
    const lit = mat.lit !== false;
    let shade = FULL;
    if (lit) {
      const a = scene.ambient,
        d = light
          ? Math.max(0, (n[0]! * light[0]! + n[1]! * light[1]! + n[2]! * light[2]!) >> 12)
          : 0,
        c = scene.light?.color ?? FULL;
      shade = [0, 1, 2].map((i) => a[i]! + ((d * c[i]!) >> 12));
    }
    const fog = lit ? scene.fog : null;
    return pts.map((q, k) => {
      const base = (mat.vertexColors && f.colors?.[k]) || mat.color || FULL;
      let c = [0, 1, 2].map((i) => clamp8((base[i]! * shade[i]!) >> 7));
      if (fog) {
        const s = Math.min(
          256,
          Math.max(0, Math.trunc(((q.z - fog.near) * 256) / Math.max(1, fog.far - fog.near))),
        );
        c = mat.map
          ? c.map((v) => (v * (256 - s)) >> 8)
          : c.map((v, i) => v + (((fog.color[i]! - v) * s) >> 8));
      }
      return c;
    });
  }

  // Splits a face into triangles and files them in the ground pass or the ordering table.
  private file(mesh: Mesh, f: Face, pts: readonly ScreenPoint[], colors: readonly Color[]): void {
    const mat = mesh.material;
    const v: PolyVertex[] = pts.map((q, k) => {
      const c = colors[k]!;
      return {
        x: q.x,
        y: q.y,
        r: c[0]!,
        g: c[1]!,
        b: c[2]!,
        u: f.uv?.[k * 2] ?? 0,
        v: f.uv?.[k * 2 + 1] ?? 0,
      };
    });
    const same = colors.every(
      (c) => c[0] === colors[0]![0] && c[1] === colors[0]![1] && c[2] === colors[0]![2],
    );
    const mode: PolyMode = mat.blending ?? (mat.map ? 'texture-shaded' : same ? 'flat' : 'gouraud');
    const tris: Prim[] = [[mode, v[0]!, v[1]!, v[2]!, mat.map]];
    if (v.length === 4) tris.push([mode, v[0]!, v[2]!, v[3]!, mat.map]);
    if (mat.ground) this.ground.push(...tris);
    else {
      const z = Math.trunc(pts.reduce((s, q) => s + q.z, 0) / pts.length);
      for (const p of tris) this.ot.add(z, p);
    }
  }
}

export { PolyRenderer, RendererOptions, ScreenPoint };
