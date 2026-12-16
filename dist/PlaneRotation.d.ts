import { PlaneCells, PlaneLayer, PlaneMap } from './PlaneTypes.js';
type Vec2 = readonly [x: number, y: number];
type Vec3 = readonly [x: number, y: number, z: number];
type RotationView = {
    matrix?: readonly [a: number, b: number, c: number, d: number, e: number, f: number];
    start?: Vec3;
    lineStep?: Vec2;
    dotStep?: Vec2;
    view?: Vec3;
    center?: Vec3;
    move?: Vec2;
    scaleX?: number;
    scaleY?: number;
    lineScale?: ArrayLike<number | null>;
};
type RotationOptions = PlaneLayer & RotationView & {
    map: PlaneMap;
    cells: PlaneCells;
    outside?: 'repeat' | 'clear';
};
declare const PLANE_ONE = 1024;
declare const SCALE_ONE = 65536;
declare function checkRotation(o: RotationOptions, height: number): void;
declare function rotationLine(o: RotationOptions, y: number, lut: Int32Array, out: Int32Array): void;
type PerspectiveView = {
    x: number;
    y: number;
    angle: number;
    height: number;
    focal?: number;
    horizon: number;
};
declare function perspectivePlane(o: PerspectiveView, width: number, rows: number): RotationView;
export { PLANE_ONE, SCALE_ONE, RotationView, RotationOptions, PerspectiveView, perspectivePlane, checkRotation, rotationLine, };
