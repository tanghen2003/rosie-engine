import { Mat3 } from './PolyMath.js';
import { Color, Material } from './Object3D.js';
import { Face, Geometry } from './Geometry.js';
import { Scene } from './Scene.js';
declare const FULL: Color;
declare function unit(v: readonly number[]): number[];
declare function turn(m: Mat3, v: readonly number[]): number[];
type Lights = {
    ambient: Color;
    dirs: number[][];
    colors: Color[];
};
declare function sceneLights(scene: Scene): Lights;
declare function shade(L: Lights, n: readonly number[]): number[];
type CornerColor = {
    c: number[];
    fog: number[] | null;
};
declare function faceColors(mat: Material, geo: Geometry, m: Mat3, f: Face, wn: readonly number[], z: readonly number[], scene: Scene, L: Lights, textured?: boolean): CornerColor[];
declare function billboardColor(mat: Material, z: number, scene: Scene): CornerColor;
export { FULL, unit, turn, Lights, sceneLights, shade, CornerColor, faceColors, billboardColor };
