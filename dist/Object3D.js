// The scene graph, shaped like three.js: objects with a position, a rotation and a scale,
// children that move with their parent, and meshes (a geometry drawn with a material).
// Everything is integers: positions in world units, angles in ANGLE_UNITS (4096 a turn),
// scale in 4.12 (ONE = 4096 is 1.0; a negative scale mirrors, so scale.x = -ONE turns a
// right-facing figure into a left-facing one, culling and lighting included). World axes: x east, y down (the ground is y = 0,
// things above it are negative), z north.
//
// A scene graph lives in the presenter, never in the game state: the presenter sets
// positions from the state each frame and draws, so snapshots and replays stay plain data.
import { ONE, mul, rotation } from './PolyMath.js';
// Three integers with set(), like three.js's Vector3.
class Vector3 {
    constructor(x = 0, y = 0, z = 0) {
        this.x = x;
        this.y = y;
        this.z = z;
    }
    set(x, y, z) {
        this.x = x;
        this.y = y;
        this.z = z;
        return this;
    }
}
// Rotation about z, then x, then y (yaw last), so a part can turn about its own joint and
// still face where its parent faces.
function euler(r) {
    return mul(rotation(0, r.y, 0), mul(rotation(r.x, 0, 0), rotation(0, 0, r.z)));
}
class Object3D {
    constructor() {
        this.position = new Vector3();
        this.rotation = new Vector3();
        this.scale = new Vector3(ONE, ONE, ONE);
        this.children = [];
        this.parent = null;
        this.visible = true;
        this.name = '';
        // World transform after updateWorld(): world point = matrixWorld * local + positionWorld.
        this.matrixWorld = [ONE, 0, 0, 0, ONE, 0, 0, 0, ONE];
        this.positionWorld = [0, 0, 0];
    }
    // Adds children, taking them from a parent they had.
    add(...objects) {
        for (const o of objects) {
            if (o === this)
                throw new RangeError('an object cannot be its own child');
            o.parent?.remove(o);
            o.parent = this;
            this.children.push(o);
        }
        return this;
    }
    remove(...objects) {
        for (const o of objects) {
            const i = this.children.indexOf(o);
            if (i < 0)
                continue;
            this.children.splice(i, 1);
            o.parent = null;
        }
        return this;
    }
    // The first object named `name` here or below, parents first.
    getObjectByName(name) {
        if (this.name === name)
            return this;
        for (const c of this.children) {
            const found = c.getObjectByName(name);
            if (found)
                return found;
        }
        return null;
    }
    // Calls fn for this object and every descendant, parents first, in the order added.
    traverse(fn) {
        fn(this);
        for (const c of this.children)
            c.traverse(fn);
    }
    // Computes the world transforms of this object and its descendants.
    updateWorld(parentM, parentT) {
        let local = euler(this.rotation);
        const s = this.scale;
        if (s.x !== ONE || s.y !== ONE || s.z !== ONE) {
            const k = [s.x, s.y, s.z];
            local = local.map((v, i) => (v * k[i % 3]) >> 12);
        }
        const p = this.position, w = this.positionWorld;
        if (parentM && parentT) {
            this.matrixWorld = mul(parentM, local);
            w[0] = parentT[0] + ((parentM[0] * p.x + parentM[1] * p.y + parentM[2] * p.z) >> 12);
            w[1] = parentT[1] + ((parentM[3] * p.x + parentM[4] * p.y + parentM[5] * p.z) >> 12);
            w[2] = parentT[2] + ((parentM[6] * p.x + parentM[7] * p.y + parentM[8] * p.z) >> 12);
        }
        else {
            this.matrixWorld = local;
            [w[0], w[1], w[2]] = [p.x, p.y, p.z];
        }
        for (const c of this.children)
            c.updateWorld(this.matrixWorld, w);
    }
}
// An object with no drawing of its own, for grouping (a figure, a level).
class Group extends Object3D {
}
// A textured rectangle that always faces the camera and shrinks with distance (trees,
// sparks, 2.5D characters). Its position is its foot (anchor 'bottom') or its center;
// width and height are in world units. The material's color, blending, ground and fog
// (unless fog: false) apply (it is never lit); `region` picks part of the texture: u, v, w, h in texels.
class Billboard extends Object3D {
    constructor(texture, width, height, material = {}, anchor = 'bottom', region = null) {
        super();
        this.texture = texture;
        this.width = width;
        this.height = height;
        this.material = material;
        this.anchor = anchor;
        this.region = region;
    }
}
class Mesh extends Object3D {
    constructor(geometry, material = {}) {
        super();
        this.geometry = geometry;
        this.material = material;
    }
}
export { Vector3, Object3D, Group, Mesh, Billboard };
