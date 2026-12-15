// Draws a poly Scene with a QuadProcessor, one command a face:
// - PolyProjector turns, culls, lights and projects the faces. One with a corner nearer than
//   the camera's `near` is dropped: a cut face would no longer fit its texture;
// - a three-cornered face is a quad whose last two corners are the same, so its texture
//   narrows to a point there;
// - light is added to the texture rather than scaling it: a color of 128 leaves a texel as
//   it is, 0 takes 16 of its 31 steps away and 255 adds 15. Faces of plain colors come out
//   as poly lights them;
// - fog takes light away from textured faces, so bright texels stay visible in full fog.
//   Textures with numbers into the color memory (a bank) take no light and no fog;
// - ground meshes are drawn first in scene order, the other faces far to near by average
//   depth (poly's OrderingTable).
// The scene's background is not drawn: the planes are behind the picture (or erase it with
// begin(color)). The frame must be begun and the textures loaded (loadTextures).
import {
  Billboard,
  Camera,
  Divide,
  Lights,
  Mesh,
  Object3D,
  OrderingTable,
  PolyProjector,
  ProjectedFace,
  Scene,
  Viewport,
  billboardColor,
} from '@rosie-engine/poly';
import { QuadCorners, QuadPoint, QuadShade, QuadTexture } from './QuadTypes.js';
import { quadColor } from './SpriteBuffer.js';
import { QuadMaterial, QuadMesh, QuadSprite } from './QuadObjects.js';
import { CommandOptions, QuadProcessor } from './QuadProcessor.js';

// Something to draw when its turn comes.
type QuadPrim = (chip: QuadProcessor) => void;
type QuadRendererOptions = { buckets?: number; zShift?: number; divide?: Divide };
type QuadRenderOptions = { viewport?: Viewport };
type Gouraud = readonly [QuadShade, QuadShade, QuadShade, QuadShade];

// Faces with a corner farther than this from the top left of the picture are left out (and
// counted as off it): drawing one line by line would take too long.
const REACH = 2048;
// With this texel a shade is the color itself.
const GRAY = 0x8000 | (16 << 10) | (16 << 5) | 16;

class QuadRenderer extends PolyProjector {
  readonly ot: OrderingTable<QuadPrim>;
  private readonly ground: QuadPrim[] = [];
  // Drawings queued for the next render, with their view depths.
  private readonly queued: [number, QuadPrim][] = [];

  constructor(o: QuadRendererOptions = {}) {
    super();
    this.ot = new OrderingTable(o.buckets ?? 1024, o.zShift ?? 2);
    this.divide = o.divide ?? 'exact';
    this.checkDivide();
  }

  // Queues a drawing for the next render, in its place at view depth z among the faces.
  // project() gives the depth of a world point, after setCamera for this frame's camera.
  drawAt(z: number, draw: QuadPrim): void {
    if (!Number.isInteger(z)) throw new RangeError(`depth ${z}`);
    this.queued.push([z, draw]);
  }

  // Drops the drawings queued with drawAt and not yet rendered.
  clearQueue(): void {
    this.queued.length = 0;
  }

  // Draws the scene into the frame the chip has begun. A viewport keeps it to a rectangle of
  // the picture. The chip's origin and clip rectangle do not matter and are left as they were.
  render(scene: Scene, camera: Camera, chip: QuadProcessor, o: QuadRenderOptions = {}): void {
    this.checkDivide();
    if (scene.fog?.mode === 'mix') throw new RangeError("quads cannot mix fog: use mode 'darken'");
    this.setCamera(camera, chip.width, chip.height, o.viewport);
    this.ot.clear();
    this.ground.length = 0;
    this.projectScene(scene);
    for (const [z, draw] of this.queued) this.ot.add(z, draw);
    this.queued.length = 0;
    const { origin, clip } = chip;
    const { x, y, w, h } = o.viewport ?? { x: 0, y: 0, w: chip.width, h: chip.height };
    chip.setOrigin(0, 0);
    chip.setClip(x, y, w, h);
    try {
      for (const draw of this.ground) draw(chip);
      this.ot.draw((draw) => draw(chip));
    } finally {
      chip.setOrigin(origin.x, origin.y);
      chip.setClip(clip.x, clip.y, clip.w, clip.h);
    }
  }

  protected override isTextured({ mesh, index }: Pick<ProjectedFace, 'mesh' | 'index'>): boolean {
    return mesh instanceof QuadMesh && !!mesh.textureOf(index);
  }

  protected override visit(node: Object3D, scene: Scene, L: Lights): void {
    if (node instanceof QuadSprite) return this.addSprite(node, scene);
    if (node instanceof Billboard)
      throw new TypeError('a quad scene takes QuadSprite, not Billboard');
    if (node instanceof Mesh && (node.material.map || node.material.blending))
      throw new TypeError('a quad scene takes QuadMesh for textures and mixing');
    if (node instanceof QuadMesh && Array.isArray(node.textures))
      if (node.textures.length !== node.geometry.faces.length)
        throw new RangeError(
          `${node.textures.length} textures for ${node.geometry.faces.length} faces`,
        );
    super.visit(node, scene, L);
  }

  protected override drawFace({ mesh, index, corners, colors }: ProjectedFace): boolean {
    const pts = corners.map((c) => this.toScreen(c.x, c.y, c.z));
    if (pts.some((p) => Math.max(p.x, -p.x, p.y, -p.y) > REACH)) return false;
    const mat = mesh.material as QuadMaterial,
      tex = mesh instanceof QuadMesh ? mesh.textureOf(index) : null;
    const at = four(pts),
      o = options(mat),
      shades = four(colors.map((c) => c.c));
    const z = Math.trunc(pts.reduce((s, p) => s + p.z, 0) / pts.length);
    this.file(mat, z, tex ? textured(tex, at, shades, o) : plain(at, shades, o));
    return true;
  }

  private addSprite(s: QuadSprite, scene: Scene): void {
    const at = this.projectBillboard(s);
    if (!at) return;
    const shade = billboardColor(s.material, at.z, scene).c;
    const [x0, x1] = s.flipX ? [at.x1 - 1, at.x0] : [at.x0, at.x1 - 1];
    const box = corners(
      { x: x0, y: at.y0 },
      { x: x1, y: at.y0 },
      { x: x1, y: at.y1 - 1 },
      { x: x0, y: at.y1 - 1 },
    );
    const draw = textured(s.texture, box, [shade, shade, shade, shade], options(s.material));
    this.file(s.material, at.z, draw);
  }

  private file(mat: QuadMaterial, z: number, draw: QuadPrim): void {
    if (mat.ground) this.ground.push(draw);
    else this.ot.add(z, draw);
  }
}

const corners = (a: QuadPoint, b: QuadPoint, c: QuadPoint, d: QuadPoint): QuadCorners => [
  a,
  b,
  c,
  d,
];

// Three corners or four, as four.
function four<T>(v: readonly T[]): [T, T, T, T] {
  return [v[0]!, v[1]!, v[2]!, v[v.length - 1]!];
}

function options({ calc, mesh, bank }: QuadMaterial): CommandOptions {
  const o: CommandOptions = { clip: 'inside' };
  if (calc) o.calc = calc;
  if (mesh) o.mesh = mesh;
  if (bank) o.bank = bank;
  return o;
}

// Colors of 0..255 as shades, where 128 is the neutral 16.
function gouraud(c: readonly (readonly number[])[]): Gouraud {
  const shade = (v: readonly number[]): QuadShade => [v[0]! >> 3, v[1]! >> 3, v[2]! >> 3];
  return [shade(c[0]!), shade(c[1]!), shade(c[2]!), shade(c[3]!)];
}

function textured(
  tex: QuadTexture,
  at: QuadCorners,
  colors: readonly (readonly number[])[],
  o: CommandOptions,
): QuadPrim {
  const shades = gouraud(colors);
  const lit =
    o.calc !== 'shadow' && !('colors' in tex) && shades.some((s) => s.some((v) => v !== 16));
  return (chip) => chip.quad(tex, at, lit ? { ...o, gouraud: shades } : o);
}

function plain(
  at: QuadCorners,
  colors: readonly (readonly number[])[],
  o: CommandOptions,
): QuadPrim {
  const shades = gouraud(colors),
    [r = 0, g = 0, b = 0] = colors[0]!;
  const same = shades.every((s) => s.every((v, i) => v === shades[0][i]));
  if (same || o.calc === 'shadow') return (chip) => chip.polygon(quadColor(r, g, b), at, o);
  return (chip) => chip.polygon(GRAY, at, { ...o, gouraud: shades });
}

export { QuadRenderer, QuadRendererOptions, QuadRenderOptions, QuadPrim };
