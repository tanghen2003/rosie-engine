import { Color, Object3D, Vector3 } from './Object3D.js';
type DirectionalLight = {
    direction: readonly number[];
    color: Color;
};
type Fog = {
    near: number;
    far: number;
    color: Color;
    mode?: 'darken' | 'mix';
};
declare const MAX_LIGHTS = 3;
declare class Scene extends Object3D {
    background: number | null;
    ambient: Color;
    lights: DirectionalLight[];
    fog: Fog | null;
}
type CameraOptions = {
    focal?: number;
    near?: number;
};
declare class Camera {
    readonly position: Vector3;
    readonly target: Vector3;
    focal: number;
    near: number;
    constructor(o?: CameraOptions);
    lookAt(x: number, y: number, z: number): this;
    orbit(x: number, y: number, z: number, distance: number, pitch: number, yaw?: number): this;
}
declare function checkCamera(c: Camera): void;
export { MAX_LIGHTS, Scene, Camera, checkCamera, CameraOptions, DirectionalLight, Fog };
