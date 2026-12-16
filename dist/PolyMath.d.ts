declare const ONE = 4096;
type Mat3 = readonly number[];
type Vec3 = [number, number, number];
declare const sin12: (angle: number) => number;
declare const cos12: (angle: number) => number;
declare function mul(a: Mat3, b: Mat3): number[];
declare function rotation(ax: number, ay: number, az: number): number[];
declare function apply(m: Mat3, x: number, y: number, z: number, out?: Vec3): Vec3;
export { ONE, Mat3, Vec3, sin12, cos12, mul, rotation, apply };
