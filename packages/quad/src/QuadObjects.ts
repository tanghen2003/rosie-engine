// What a QuadRenderer draws besides the scene graph it shares with poly (Scene, Group,
// lights, animation): meshes whose faces each take a whole texture, and upright sprites
// that face the camera. Faces have no texture coordinates here: corners 0, 1, 2 and 3 get
// the texture's top left, top right, bottom right and bottom left. To use a model that has
// coordinates, cut its texture up first (see bakeTextures).
import { Geometry, Material, Mesh, Object3D } from '@rosie-engine/poly';
import { QuadDraw, QuadTexture } from './QuadTypes.js';
import { QuadVram } from './QuadVram.js';

// A poly material without its texture and mixing, and with the quad chip's own: calc, mesh
// and bank (QuadDraw).
type QuadMaterial = Omit<Material, 'map' | 'blending'> & {
  map?: never;
  blending?: never;
} & QuadDraw;

// One texture for every face, or a list with one for each; null is a plain face.
type FaceTextures = QuadTexture | null | readonly (QuadTexture | null)[];

class QuadMesh extends Mesh {
  declare material: QuadMaterial;

  constructor(
    geometry: Geometry,
    public textures: FaceTextures = null,
    material: QuadMaterial = {},
  ) {
    super(geometry, material);
  }

  textureOf(face: number): QuadTexture | null {
    const t = this.textures;
    return isList(t) ? (t[face] ?? null) : t;
  }
}

const isList = (t: FaceTextures): t is readonly (QuadTexture | null)[] => Array.isArray(t);

// A whole texture that faces the camera and shrinks with distance, width x height in world
// units. Its position is its foot (anchor 'bottom') or its center. Never lit; fog darkens it.
class QuadSprite extends Object3D {
  flipX = false;

  constructor(
    public texture: QuadTexture,
    public width: number,
    public height: number,
    public material: QuadMaterial = {},
    public anchor: 'bottom' | 'center' = 'bottom',
  ) {
    super();
  }
}

// Loads every texture used at or below an object. Those already loaded take no more room.
function loadTextures(vram: QuadVram, root: Object3D): void {
  root.traverse((n) => {
    if (n instanceof QuadSprite) vram.load(n.texture);
    else if (n instanceof QuadMesh)
      for (const t of isList(n.textures) ? n.textures : [n.textures]) if (t) vram.load(t);
  });
}

export { QuadMaterial, FaceTextures, QuadMesh, QuadSprite, loadTextures };
