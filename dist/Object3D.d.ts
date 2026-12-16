import { Mat3 } from './PolyMath.js';
import { Geometry } from './Geometry.js';
import { PolyTexture, SemiMode } from './PolyTypes.js';
type Color = readonly number[];
declare class Vector3 {
    x: number;
    y: number;
    z: number;
    constructor(x?: number, y?: number, z?: number);
    set(x: number, y: number, z: number): this;
}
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
declare class Object3D {
    readonly position: Vector3;
    readonly rotation: Vector3;
    readonly scale: Vector3;
    readonly children: Object3D[];
    parent: Object3D | null;
    visible: boolean;
    name: string;
    matrixWorld: Mat3;
    readonly positionWorld: number[];
    add(...objects: Object3D[]): this;
    remove(...objects: Object3D[]): this;
    getObjectByName(name: string): Object3D | null;
    traverse(fn: (o: Object3D) => void): void;
    updateWorld(parentM?: Mat3, parentT?: readonly number[]): void;
}
declare class Group extends Object3D {
}
declare class Billboard extends Object3D {
    texture: PolyTexture;
    width: number;
    height: number;
    material: Material;
    anchor: 'bottom' | 'center';
    region: readonly number[] | null;
    constructor(texture: PolyTexture, width: number, height: number, material?: Material, anchor?: 'bottom' | 'center', region?: readonly number[] | null);
}
declare class Mesh extends Object3D {
    geometry: Geometry;
    material: Material;
    constructor(geometry: Geometry, material?: Material);
}
export { Vector3, Material, Color, Object3D, Group, Mesh, Billboard };
