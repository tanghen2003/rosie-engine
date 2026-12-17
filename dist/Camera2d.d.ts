type Camera2d = {
    x: number;
    y: number;
    width: number;
    height: number;
};
type Rect2d = {
    x: number;
    y: number;
    w: number;
    h: number;
};
type CameraFollow = {
    deadZone?: Rect2d;
    bounds?: Rect2d;
    lerp?: number;
};
declare function camera2d(width: number, height: number, x?: number, y?: number): Camera2d;
declare function clampCamera(cam: Camera2d, bounds: Rect2d): Camera2d;
declare function followCamera(cam: Camera2d, tx: number, ty: number, o?: CameraFollow): Camera2d;
declare function parallax(value: number, factor: number): number;
export { Camera2d, Rect2d, CameraFollow, camera2d, followCamera, clampCamera, parallax };
