// Draws a Scene through a Camera into a Framebuffer15, the way a 32-bit console would:
// - every corner is turned and moved in 4.12 integers and projected to whole pixels (the
//   vertex wobble of the era);
// - a face is dropped when it points away from the eye (unless double-sided) or is off the
//   picture; faces reaching in front of the camera's `near` are dropped, cut or split as
//   the `near` option says (see PolyClip);
// - faces are lit from their normal or from corner normals (see PolyLighting), fogged per
//   corner by depth, and drawn flat, gouraud or textured, opaque or semi-transparent;
// - billboards are camera-facing textured rectangles, sized by depth;
// - ground meshes are drawn first in scene order; every other face goes into an ordering
//   table by its average depth and is drawn far to near. There is no depth buffer.
// A viewport limits the picture to a rectangle of the framebuffer (split screens, insets).
// With divide 'table', corners project through the era's table divide (PolyDivide): a
// pixel off here and there, and very near points squashed toward the middle.
// The options (nearMode, subdivideSize, subdivideLevels) can change between renders, and
// each render counts the faces it looked at, drew and left out, and why.
import { fixedAtan2, isqrt } from '@rosie-engine/core';
import { Mat3, mul, rotation } from './PolyMath.js';
import { Framebuffer15 } from './Framebuffer15.js';
import { OrderingTable } from './OrderingTable.js';
import { triangle } from './PolyRaster.js';
import { divideTable } from './PolyDivide.js';
import { PolyMode, PolyTexture, PolyVertex, SemiMode } from './PolyTypes.js';
import { Billboard, Mesh, Object3D } from './Object3D.js';
import {
  CornerColor,
  Lights,
  billboardColor,
  faceColors,
  sceneLights,
  turn,
} from './PolyLighting.js';
import { ViewCorner, clipNear, split } from './PolyClip.js';
import { Camera, Scene, checkCamera } from './Scene.js';
import type { PolyMeter } from './HardwareCheck.js';

type Tri = [
  mode: PolyMode,
  a: PolyVertex,
  b: PolyVertex,
  c: PolyVertex,
  tex?: PolyTexture,
  semi?: SemiMode,
];
// A 2D drawing queued with drawAt, called with the framebuffer when its turn comes.
type Draw2d = (fb: Framebuffer15) => void;
type Prim = Tri | Draw2d;
// A point in view space and on the picture; z < 0 marks one nearer than `near`.
type ScreenPoint = { x: number; y: number; z: number };
type NearMode = 'drop' | 'clip' | 'subdivide';
// How a four-cornered face becomes two triangles: 'fan' (corners 0-1-2 and 0-2-3, the
// default) or 'hardware' (0-1-3 and 1-3-2: the era's GPU took a quad's corners in Z order
// and drew triangles 1-2-3 and 2-3-4, so the other diagonal; it changes how textures swim).
type QuadSplit = 'fan' | 'hardware';
// How a corner's position is divided by its depth: 'exact', or 'table' the way the era's
// geometry coprocessor did (see PolyDivide).
type Divide = 'exact' | 'table';
type RendererOptions = {
  buckets?: number;
  zShift?: number;
  near?: NearMode;
  subdivideSize?: number; // pixels (default 64)
  subdivideLevels?: number; // default 2
  quadSplit?: QuadSplit; // default 'fan'
  divide?: Divide; // default 'exact'
};
type Viewport = { x: number; y: number; w: number; h: number };
type RenderOptions = { viewport?: Viewport };
// How one face is drawn, decided once for all its pieces.
type FaceDraw = { mode: PolyMode; tex?: PolyTexture; semi?: SemiMode; ground: boolean };

const NEAR_MODES: readonly NearMode[] = ['drop', 'clip', 'subdivide'];
const QUAD_SPLITS: readonly QuadSplit[] = ['fan', 'hardware'];

class PolyRenderer {
  readonly ot: OrderingTable<Prim>;
  nearMode: NearMode;
  subdivideSize: number;
  subdivideLevels: number;
  quadSplit: QuadSplit;
  divide: Divide;
  private readonly ground: Tri[] = [];
  // 2D drawings queued for the next render, with their view depths.
  private readonly queued: [number, Draw2d][] = [];
  // Counts for the last render, billboards included: faces looked at and drawn, and those
  // left out for facing away, reaching nearer than `near`, or lying off the picture.
  faces = 0;
  drawn = 0;
  backFaces = 0;
  nearFaces = 0;
  offPicture = 0;
  private view: Mat3 = rotation(0, 0, 0);
  private readonly eye = [0, 0, 0];
  private vp: Viewport = { x: 0, y: 0, w: 320, h: 240 };
  private focal = 256;
  private near = 32;
  // The framebuffer's meter during a render (see HardwareCheck).
  private meter: PolyMeter | null = null;

  constructor(o: RendererOptions = {}) {
    this.ot = new OrderingTable(o.buckets ?? 1024, o.zShift ?? 2);
    this.nearMode = o.near ?? 'drop';
    this.subdivideSize = o.subdivideSize ?? 64;
    this.subdivideLevels = o.subdivideLevels ?? 2;
    this.quadSplit = o.quadSplit ?? 'fan';
    this.divide = o.divide ?? 'exact';
    this.checkOptions();
  }

  private checkOptions(): void {
    if (!NEAR_MODES.includes(this.nearMode))
      throw new RangeError(`near mode ${String(this.nearMode)}`);
    if (!QUAD_SPLITS.includes(this.quadSplit))
      throw new RangeError(`quad split ${String(this.quadSplit)}`);
    if (this.divide !== 'exact' && this.divide !== 'table')
      throw new RangeError(`divide ${String(this.divide)}`);
    const { subdivideSize: size, subdivideLevels: levels } = this;
    if (!Number.isInteger(size) || size < 1) throw new RangeError(`subdivide size ${size}`);
    if (!Number.isInteger(levels) || levels < 0) throw new RangeError(`subdivide levels ${levels}`);
  }

  // Aims at the camera for a picture of width x height, or for a viewport (render does
  // this itself).
  setCamera(camera: Camera, width: number, height: number, viewport?: Viewport): void {
    const p = camera.position,
      t = camera.target;
    const dx = t.x - p.x,
      dy = t.y - p.y,
      dz = t.z - p.z;
    const yaw = fixedAtan2(dx, dz),
      pitch = fixedAtan2(dy, isqrt(dx * dx + dz * dz));
    this.view = mul(rotation(pitch, 0, 0), rotation(0, -yaw, 0));
    [this.eye[0], this.eye[1], this.eye[2]] = [p.x, p.y, p.z];
    this.vp = viewport ?? { x: 0, y: 0, w: width, h: height };
    checkCamera(camera);
    [this.focal, this.near] = [camera.focal, camera.near];
  }

  // A world point in view space: x right, y down, z away from the eye.
  private toView(x: number, y: number, z: number): number[] {
    const m = this.view,
      e = this.eye;
    const ex = x - e[0]!,
      ey = y - e[1]!,
      ez = z - e[2]!;
    return [
      (m[0]! * ex + m[1]! * ey + m[2]! * ez) >> 12,
      (m[3]! * ex + m[4]! * ey + m[5]! * ez) >> 12,
      (m[6]! * ex + m[7]! * ey + m[8]! * ez) >> 12,
    ];
  }

  private toScreen(vx: number, vy: number, vz: number): ScreenPoint {
    const v = this.vp;
    if (this.divide === 'table') {
      const q = divideTable(this.focal, vz);
      return {
        x: v.x + (v.w >> 1) + Math.floor((vx * q) / 65536),
        y: v.y + (v.h >> 1) + Math.floor((vy * q) / 65536),
        z: vz,
      };
    }
    return {
      x: v.x + (v.w >> 1) + Math.trunc((vx * this.focal) / vz),
      y: v.y + (v.h >> 1) + Math.trunc((vy * this.focal) / vz),
      z: vz,
    };
  }

  // Where a world point lands on the picture of the last camera set; z < 0 when nearer than
  // `near`. For things drawn over the picture (bars over heads, labels).
  project(x: number, y: number, z: number): ScreenPoint {
    const [vx = 0, vy = 0, vz = 0] = this.toView(x, y, z);
    return vz < this.near ? { x: 0, y: 0, z: -1 } : this.toScreen(vx, vy, vz);
  }

  // Queues a 2D drawing (sprites, lines, text) for the next render, drawn in the ordering
  // table at view depth z among the faces: nearer faces cover it, farther ones it covers.
  // project() gives the depth of a world point (after setCamera for this frame's camera).
  // The queue waits for a render: a frame that queues and then skips rendering should
  // call clearQueue, or its drawings appear in the next frame.
  drawAt(z: number, draw: Draw2d): void {
    if (!Number.isInteger(z)) throw new RangeError(`depth ${z}`);
    this.queued.push([z, draw]);
  }

  // Drops the drawings queued with drawAt and not yet rendered.
  clearQueue(): void {
    this.queued.length = 0;
  }

  render(scene: Scene, camera: Camera, fb: Framebuffer15, o: RenderOptions = {}): void {
    const vp = o.viewport;
    this.checkOptions();
    this.setCamera(camera, fb.width, fb.height, vp);
    this.meter = fb.meter;
    if (vp) fb.setClip(vp.x, vp.y, vp.w, vp.h);
    if (scene.background !== null) {
      if (vp) fb.rect(vp.x, vp.y, vp.w, vp.h, scene.background);
      else fb.clear(scene.background);
    }
    scene.updateWorld();
    this.ot.clear();
    this.ground.length = 0;
    this.faces = this.drawn = this.backFaces = this.nearFaces = this.offPicture = 0;
    const L = sceneLights(scene);
    const walk = (n: Object3D): void => {
      if (!n.visible) return;
      if (n instanceof Mesh) this.addMesh(n, scene, L);
      else if (n instanceof Billboard) this.addBillboard(n, scene);
      for (const c of n.children) walk(c);
    };
    walk(scene);
    for (const [z, fn] of this.queued) this.ot.add(z, fn);
    this.queued.length = 0;
    const draw = (p: Prim) => {
      if (typeof p === 'function') p(fb);
      else triangle(fb, p[0], p[1], p[2], p[3], p[4], p[5]);
    };
    for (const p of this.ground) draw(p);
    this.ot.draw(draw);
    if (vp) fb.resetClip();
  }

  // Turns, culls, lights and files every face of one mesh.
  private addMesh(mesh: Mesh, scene: Scene, L: Lights): void {
    const m = mesh.matrixWorld,
      t = mesh.positionWorld,
      geo = mesh.geometry,
      mat = mesh.material;
    const world = geo.positions.map(([x = 0, y = 0, z = 0]) => [
      ((m[0]! * x + m[1]! * y + m[2]! * z) >> 12) + t[0]!,
      ((m[3]! * x + m[4]! * y + m[5]! * z) >> 12) + t[1]!,
      ((m[6]! * x + m[7]! * y + m[8]! * z) >> 12) + t[2]!,
    ]);
    const view = world.map((w) => this.toView(w[0]!, w[1]!, w[2]!));
    for (const f of geo.faces) {
      this.faces++;
      const wn = turn(m, f.normal);
      if (!mat.doubleSided && !mat.blending && !this.facesEye(wn, world[f.idx[0]!]!)) {
        this.backFaces++;
        continue;
      }
      const vs = f.idx.map((i) => view[i]!);
      const near = vs.some((v) => v[2]! < this.near);
      if (near && this.nearMode === 'drop') {
        this.nearFaces++;
        continue;
      }
      if (!near && !this.onPicture(vs.map((v) => this.toScreen(v[0]!, v[1]!, v[2]!)))) {
        this.offPicture++;
        continue;
      }
      const colors = faceColors(
        mat,
        geo,
        m,
        f,
        wn,
        vs.map((v) => v[2]!),
        scene,
        L,
      );
      const corners = vs.map((v, k) => corner(v, colors[k]!, f.uv, k));
      if (this.emit(corners, faceDraw(mesh, colors), 0)) this.drawn++;
      else if (near) this.nearFaces++;
      else this.offPicture++;
    }
  }

  // Projects a face's corners, cutting or splitting it first as the near mode says, and
  // files its triangles. Whether anything was filed.
  private emit(f: ViewCorner[], d: FaceDraw, level: number): boolean {
    const deeper = this.nearMode === 'subdivide' && level < this.subdivideLevels;
    if (f.some((c) => c.z < this.near)) {
      if (deeper) return this.emitAll(split(f), d, level + 1);
      if (this.nearMode !== 'clip') return false;
      f = clipNear(f, this.near);
      this.meter?.extension('near-plane clipping');
      if (f.length < 3) return false;
    }
    const pts = f.map((c) => this.toScreen(c.x, c.y, c.z));
    if (deeper && f.length <= 4) {
      const xs = pts.map((p) => p.x),
        ys = pts.map((p) => p.y);
      const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      if (size > this.subdivideSize) return this.emitAll(split(f), d, level + 1);
    }
    if (!this.onPicture(pts)) return false;
    this.file(f, pts, d);
    return true;
  }

  private emitAll(pieces: ViewCorner[][], d: FaceDraw, level: number): boolean {
    let any = false;
    for (const p of pieces) any = this.emit(p, d, level) || any;
    return any;
  }

  // Whether a face with world normal n through point p faces the eye.
  private facesEye(n: readonly number[], p: readonly number[]): boolean {
    const e = this.eye;
    return n[0]! * (e[0]! - p[0]!) + n[1]! * (e[1]! - p[1]!) + n[2]! * (e[2]! - p[2]!) > 0;
  }

  private onPicture(v: readonly ScreenPoint[]): boolean {
    const { x, y, w, h } = this.vp;
    if (v.every((q) => q.x < x) || v.every((q) => q.x >= x + w)) return false;
    return !(v.every((q) => q.y < y) || v.every((q) => q.y >= y + h));
  }

  // Splits a polygon into triangles (a fan, or a quad split the quadSplit way) and files them in the ground pass or the
  // ordering table by their average depth.
  private file(f: readonly ViewCorner[], pts: readonly ScreenPoint[], d: FaceDraw): void {
    const v: PolyVertex[] = f.map((c, k) => ({ ...c, x: pts[k]!.x, y: pts[k]!.y }));
    const tris: Tri[] = [];
    if (v.length === 4 && this.quadSplit === 'hardware')
      tris.push(
        [d.mode, v[0]!, v[1]!, v[3]!, d.tex, d.semi],
        [d.mode, v[1]!, v[3]!, v[2]!, d.tex, d.semi],
      );
    else
      for (let k = 1; k + 1 < v.length; k++)
        tris.push([d.mode, v[0]!, v[k]!, v[k + 1]!, d.tex, d.semi]);
    if (d.ground) this.ground.push(...tris);
    else {
      const z = Math.trunc(pts.reduce((s, q) => s + q.z, 0) / pts.length);
      for (const p of tris) this.ot.add(z, p);
    }
  }

  // A camera-facing rectangle at the billboard's world position.
  private addBillboard(bb: Billboard, scene: Scene): void {
    this.faces++;
    const t = bb.positionWorld;
    const [vx = 0, vy = 0, vz = 0] = this.toView(t[0]!, t[1]!, t[2]!);
    if (vz < this.near) {
      this.nearFaces++;
      return;
    }
    const p = this.toScreen(vx, vy, vz),
      hw = Math.trunc((bb.width * this.focal) / (2 * vz)),
      h = Math.trunc((bb.height * this.focal) / vz);
    const top = bb.anchor === 'bottom' ? p.y - h : p.y - (h >> 1);
    const [u = 0, v = 0, w = bb.texture.w, rh = bb.texture.h] = bb.region ?? [];
    const col = billboardColor(bb.material, vz, scene);
    const box = [
      [p.x - hw, top, u, v],
      [p.x + hw, top, u + w, v],
      [p.x + hw, top + h, u + w, v + rh],
      [p.x - hw, top + h, u, v + rh],
    ];
    const pts = box.map(([x = 0, y = 0]) => ({ x, y, z: vz }));
    if (hw <= 0 || h <= 0 || !this.onPicture(pts)) {
      this.offPicture++;
      return;
    }
    const f = box.map(([x = 0, y = 0, uu = 0, vv = 0]) => corner([x, y, vz], col, [uu, vv], 0));
    const plain = !col.fog && col.c.every((c) => c === 128);
    const mode: PolyMode = col.fog ? 'texture-fog' : plain ? 'texture' : 'texture-shaded';
    this.file(f, pts, {
      mode,
      tex: bb.texture,
      semi: bb.material.blending,
      ground: !!bb.material.ground,
    });
    this.drawn++;
  }
}

// A view-space corner with its color, fog color and texture coordinates (pair k of uv).
function corner(
  v: readonly number[],
  c: CornerColor,
  uv: readonly number[] | undefined,
  k: number,
): ViewCorner {
  return {
    x: v[0]!,
    y: v[1]!,
    z: v[2]!,
    r: c.c[0]!,
    g: c.c[1]!,
    b: c.c[2]!,
    u: uv?.[k * 2] ?? 0,
    v: uv?.[k * 2 + 1] ?? 0,
    fr: c.fog?.[0] ?? 0,
    fg: c.fog?.[1] ?? 0,
    fb: c.fog?.[2] ?? 0,
  };
}

// How a mesh's face is drawn: one-color semi-transparent, textured, flat or gouraud.
function faceDraw(mesh: Mesh, colors: readonly CornerColor[]): FaceDraw {
  const mat = mesh.material,
    ground = !!mat.ground;
  if (mat.blending && !mat.map && !mat.vertexColors) return { mode: mat.blending, ground };
  if (mat.map)
    return {
      mode: colors.some((c) => c.fog) ? 'texture-fog' : 'texture-shaded',
      tex: mat.map,
      semi: mat.blending,
      ground,
    };
  const a = colors[0]!.c;
  const same = colors.every(({ c }) => c[0] === a[0] && c[1] === a[1] && c[2] === a[2]);
  return { mode: same ? 'flat' : 'gouraud', semi: mat.blending, ground };
}

export {
  PolyRenderer,
  RendererOptions,
  RenderOptions,
  Viewport,
  NearMode,
  QuadSplit,
  Divide,
  ScreenPoint,
};
