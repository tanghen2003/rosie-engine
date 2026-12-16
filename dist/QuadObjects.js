// What a QuadRenderer draws besides the scene graph it shares with poly (Scene, Group,
// lights, animation): meshes whose faces each take a whole texture, and upright sprites
// that face the camera. Faces have no texture coordinates here: corners 0, 1, 2 and 3 get
// the texture's top left, top right, bottom right and bottom left. To use a model that has
// coordinates, cut its texture up first (see bakeTextures).
import { Mesh, Object3D } from '@rosie-engine/poly';
class QuadMesh extends Mesh {
    constructor(geometry, textures = null, material = {}) {
        super(geometry, material);
        this.textures = textures;
    }
    textureOf(face) {
        const t = this.textures;
        return isList(t) ? (t[face] ?? null) : t;
    }
}
const isList = (t) => Array.isArray(t);
// A whole texture that faces the camera and shrinks with distance, width x height in world
// units. Its position is its foot (anchor 'bottom') or its center. Never lit; fog darkens it.
class QuadSprite extends Object3D {
    constructor(texture, width, height, material = {}, anchor = 'bottom') {
        super();
        this.texture = texture;
        this.width = width;
        this.height = height;
        this.material = material;
        this.anchor = anchor;
        this.flipX = false;
    }
}
// Loads every texture used at or below an object. Those already loaded take no more room.
function loadTextures(vram, root) {
    root.traverse((n) => {
        if (n instanceof QuadSprite)
            vram.load(n.texture);
        else if (n instanceof QuadMesh)
            for (const t of isList(n.textures) ? n.textures : [n.textures])
                if (t)
                    vram.load(t);
    });
}
export { QuadMesh, QuadSprite, loadTextures };
