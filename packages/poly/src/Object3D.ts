// The scene graph, shaped like three.js: objects with a position, a rotation and a scale,
// children that move with their parent, and meshes (a geometry drawn with a material).
// Everything is integers: positions in world units, angles in ANGLE_UNITS (4096 a turn),
// scale in 4.12 (ONE = 4096 is 1.0; a negative scale mirrors, so scale.x = -ONE turns a
// right-facing figure into a left-facing one, culling and lighting included). World axes: x east, y down (the ground is y = 0,
// things above it are negative), z north.
//
// A scene graph lives in the presenter, never in the game state: the presenter sets
// positions from the state each frame and draws, so snapshots and replays stay plain data.
import { Mat3, ONE, mul, rotation } from './PolyMath.js';
import { Geometry } from './Geometry.js';
import { PolyTexture, SemiMode } from './PolyTypes.js';

type Color = readonly number[];

// Three integers with set(), like three.js's Vector3.
class Vector3 {
  constructor(
    public x = 0,
    public y = 0,
    public z = 0,
  ) {}

  set(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
}

// How a mesh is drawn.
// - color: [r, g, b], 128 per channel being a texture's own color (and full light);
// - map: a texture, mapped by each face's uv;
// - lit: shaded by the scene's lights and fog (default true); unlit meshes keep their color;
// - fog: false keeps a lit mesh or a billboard out of the scene's fog (a moon, a beacon);
// - vertexColors: use the geometry's per-corner colors instead of `color`;
// - blending: 'blend' (B/2 + F/2), 'add' (B + F), 'subtract' (B - F) or 'quarter'
//   (B + F/4). Semi-transparent meshes draw both sides. Without a map or vertexColors the
//   mesh is one unlit color; with a map only the texels marked semi-transparent mix (mark
//   them all with semiTexture for a glow);
// - ground: drawn before everything else, in scene order, instead of sorted by depth: floors
//   and the decals laid on them;
// - doubleSided: draw faces that point away too.
type Material = {
  color?: Color;
  map?: PolyTexture;
  lit?: boolean;
  fog?: boolean;
  vertexColors?: boolean;
  blending?: SemiMode;
  ground?: boolean;
  doubleSided?: boolean;
};

// Rotation about z, then x, then y (yaw last), so a part can turn about its own joint and
// still face where its parent faces.
function euler(r: Vector3): number[] {
  return mul(rotation(0, r.y, 0), mul(rotation(r.x, 0, 0), rotation(0, 0, r.z)));
}

class Object3D {
  readonly position = new Vector3();
  readonly rotation = new Vector3();
  readonly scale = new Vector3(ONE, ONE, ONE);
  readonly children: Object3D[] = [];
  parent: Object3D | null = null;
  visible = true;
  name = '';
  // World transform after updateWorld(): world point = matrixWorld * local + positionWorld.
  matrixWorld: Mat3 = [ONE, 0, 0, 0, ONE, 0, 0, 0, ONE];
  readonly positionWorld = [0, 0, 0];

  // Adds children, taking them from a parent they had.
  add(...objects: Object3D[]): this {
    for (const o of objects) {
      if (o === this) throw new RangeError('an object cannot be its own child');
      o.parent?.remove(o);
      o.parent = this;
      this.children.push(o);
    }
    return this;
  }

  remove(...objects: Object3D[]): this {
    for (const o of objects) {
      const i = this.children.indexOf(o);
      if (i < 0) continue;
      this.children.splice(i, 1);
      o.parent = null;
    }
    return this;
  }

  // The first object named `name` here or below, parents first.
  getObjectByName(name: string): Object3D | null {
    if (this.name === name) return this;
    for (const c of this.children) {
      const found = c.getObjectByName(name);
      if (found) return found;
    }
    return null;
  }

  // Calls fn for this object and every descendant, parents first, in the order added.
  traverse(fn: (o: Object3D) => void): void {
    fn(this);
    for (const c of this.children) c.traverse(fn);
  }

  // Computes the world transforms of this object and its descendants.
  updateWorld(parentM?: Mat3, parentT?: readonly number[]): void {
    let local = euler(this.rotation);
    const s = this.scale;
    if (s.x !== ONE || s.y !== ONE || s.z !== ONE) {
      const k = [s.x, s.y, s.z];
      local = local.map((v, i) => (v * k[i % 3]!) >> 12);
    }
    const p = this.position,
      w = this.positionWorld;
    if (parentM && parentT) {
      this.matrixWorld = mul(parentM, local);
      w[0] = parentT[0]! + ((parentM[0]! * p.x + parentM[1]! * p.y + parentM[2]! * p.z) >> 12);
      w[1] = parentT[1]! + ((parentM[3]! * p.x + parentM[4]! * p.y + parentM[5]! * p.z) >> 12);
      w[2] = parentT[2]! + ((parentM[6]! * p.x + parentM[7]! * p.y + parentM[8]! * p.z) >> 12);
    } else {
      this.matrixWorld = local;
      [w[0], w[1], w[2]] = [p.x, p.y, p.z];
    }
    for (const c of this.children) c.updateWorld(this.matrixWorld, w);
  }
}

// An object with no drawing of its own, for grouping (a figure, a level).
class Group extends Object3D {}

// A textured rectangle that always faces the camera and shrinks with distance (trees,
// sparks, 2.5D characters). Its position is its foot (anchor 'bottom') or its center;
// width and height are in world units. The material's color, blending, ground and fog
// (unless fog: false) apply (it is never lit); `region` picks part of the texture: u, v, w, h in texels.
class Billboard extends Object3D {
  constructor(
    public texture: PolyTexture,
    public width: number,
    public height: number,
    public material: Material = {},
    public anchor: 'bottom' | 'center' = 'bottom',
    public region: readonly number[] | null = null,
  ) {
    super();
  }
}

class Mesh extends Object3D {
  constructor(
    public geometry: Geometry,
    public material: Material = {},
  ) {
    super();
  }
}

export { Vector3, Material, Color, Object3D, Group, Mesh, Billboard };
