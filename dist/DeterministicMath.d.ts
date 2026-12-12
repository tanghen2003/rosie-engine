declare const ANGLE_UNITS = 4096;
declare const FIXED_ONE = 65536;
declare function wrapAngle(angle: number): number;
declare function fixedSin(angle: number): number;
declare function fixedCos(angle: number): number;
declare function fixedAtan2(y: number, x: number): number;
declare function isqrt(n: number): number;
declare function fixedVector(angle: number, length: number): [number, number];
export { ANGLE_UNITS, FIXED_ONE, fixedSin, fixedCos, fixedAtan2, fixedVector, isqrt, wrapAngle };
