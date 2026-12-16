import { Geometry, Material, Mesh, Object3D } from '@rosie-engine/poly';
import { QuadDraw, QuadTexture } from './QuadTypes.js';
import { QuadVram } from './QuadVram.js';
type QuadMaterial = Omit<Material, 'map' | 'blending'> & {
    map?: never;
    blending?: never;
} & QuadDraw;
type FaceTextures = QuadTexture | null | readonly (QuadTexture | null)[];
declare class QuadMesh extends Mesh {
    textures: FaceTextures;
    material: QuadMaterial;
    constructor(geometry: Geometry, textures?: FaceTextures, material?: QuadMaterial);
    textureOf(face: number): QuadTexture | null;
}
declare class QuadSprite extends Object3D {
    texture: QuadTexture;
    width: number;
    height: number;
    material: QuadMaterial;
    anchor: 'bottom' | 'center';
    flipX: boolean;
    constructor(texture: QuadTexture, width: number, height: number, material?: QuadMaterial, anchor?: 'bottom' | 'center');
}
declare function loadTextures(vram: QuadVram, root: Object3D): void;
export { QuadMaterial, FaceTextures, QuadMesh, QuadSprite, loadTextures };
