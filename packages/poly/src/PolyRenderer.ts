// Draws a Scene through a Camera into a Framebuffer15, the way a 32-bit console would:
// - PolyProjector turns, culls, lights and projects the faces; those reaching in front of
//   the camera's `near` are dropped, cut or split as the `near` option says (see PolyClip);
// - faces are drawn as triangles: flat, gouraud or textured, opaque or semi-transparent;
// - billboards are camera-facing textured rectangles, sized by depth;
// - ground meshes are drawn first in scene order; every other face goes into an ordering
//   table by its average depth and is drawn far to near. There is no depth buffer.
// A viewport limits the picture to a rectangle of the framebuffer (split screens, insets).
// The options (nearMode, subdivideSize, subdivideLevels) can change between renders.
import { Framebuffer15 } from './Framebuffer15.js';
import { OrderingTable } from './OrderingTable.js';
import { triangle } from './PolyRaster.js';
import { PolyMode, PolyTexture, PolyVertex, SemiMode } from './PolyTypes.js';
import { Billboard, Mesh, Object3D } from './Object3D.js';
import { CornerColor, Lights, billboardColor } from './PolyLighting.js';
import { ViewCorner, clipNear, split } from './PolyClip.js';
import { Camera, Scene } from './Scene.js';
import {
  Divide,
  PolyProjector,
  ProjectedFace,
  ScreenPoint,
  Viewport,
  corner,
} from './PolyProjector.js';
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
type NearMode = 'drop' | 'clip' | 'subdivide';
// How a four-cornered face becomes two triangles: 'fan' (corners 0-1-2 and 0-2-3, the
// default) or 'hardware' (0-1-3 and 1-3-2: the era's GPU took a quad's corners in Z order
// and drew triangles 1-2-3 and 2-3-4, so the other diagonal; it changes how textures swim).
type QuadSplit = 'fan' | 'hardware';
type RendererOptions = {
  buckets?: number;
  zShift?: number;
  near?: NearMode;
  subdivideSize?: number; // pixels (default 64)
  subdivideLevels?: number; // default 2
  quadSplit?: QuadSplit; // default 'fan'
  divide?: Divide; // default 'exact'
};
type RenderOptions = { viewport?: Viewport };
// How one face is drawn, decided once for all its pieces.
type FaceDraw = { mode: PolyMode; tex?: PolyTexture; semi?: SemiMode; ground: boolean };

const NEAR_MODES: readonly NearMode[] = ['drop', 'clip', 'subdivide'];
const QUAD_SPLITS: readonly QuadSplit[] = ['fan', 'hardware'];

class PolyRenderer extends PolyProjector {
  readonly ot: OrderingTable<Prim>;
  nearMode: NearMode;
  subdivideSize: number;
  subdivideLevels: number;
  quadSplit: QuadSplit;
  private readonly ground: Tri[] = [];
  // 2D drawings queued for the next render, with their view depths.
  private readonly queued: [number, Draw2d][] = [];
  // The framebuffer's meter during a render (see HardwareCheck).
  private meter: PolyMeter | null = null;

  constructor(o: RendererOptions = {}) {
    super();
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
    this.checkDivide();
    const { subdivideSize: size, subdivideLevels: levels } = this;
    if (!Number.isInteger(size) || size < 1) throw new RangeError(`subdivide size ${size}`);
    if (!Number.isInteger(levels) || levels < 0) throw new RangeError(`subdivide levels ${levels}`);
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
    this.ot.clear();
    this.ground.length = 0;
    this.projectScene(scene);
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

  protected override get keepsNear(): boolean {
    return this.nearMode !== 'drop';
  }

  protected override drawFace(face: ProjectedFace): boolean {
    return this.emit(face.corners, faceDraw(face.mesh, face.colors), 0);
  }

  protected override visit(node: Object3D, scene: Scene, L: Lights): void {
    if (node instanceof Billboard) this.addBillboard(node, scene);
    else super.visit(node, scene, L);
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
    const at = this.projectBillboard(bb);
    if (!at) return;
    const { x0, y0, x1, y1, z } = at;
    const [u = 0, v = 0, w = bb.texture.w, rh = bb.texture.h] = bb.region ?? [];
    const col = billboardColor(bb.material, z, scene);
    const box = [
      [x0, y0, u, v],
      [x1, y0, u + w, v],
      [x1, y1, u + w, v + rh],
      [x0, y1, u, v + rh],
    ];
    const pts = box.map(([x = 0, y = 0]) => ({ x, y, z }));
    const f = box.map(([x = 0, y = 0, uu = 0, vv = 0]) => corner([x, y, z], col, [uu, vv], 0));
    const plain = !col.fog && col.c.every((c) => c === 128);
    const mode: PolyMode = col.fog ? 'texture-fog' : plain ? 'texture' : 'texture-shaded';
    this.file(f, pts, {
      mode,
      tex: bb.texture,
      semi: bb.material.blending,
      ground: !!bb.material.ground,
    });
  }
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

export { PolyRenderer, RendererOptions, RenderOptions, NearMode, QuadSplit };
