type Color = readonly number[];
type Face = {
    idx: readonly number[];
    normal: readonly number[];
    uv?: readonly number[];
    colors?: readonly Color[];
};
declare class Geometry {
    positions: number[][];
    faces: Face[];
    normals: number[][] | null;
    constructor(positions: number[][], faces: Face[], normals?: number[][] | null);
    merge(other: Geometry): Geometry;
}
declare function computeVertexNormals(g: Geometry): Geometry;
type BoxSide = 'top' | 'bottom' | 'north' | 'south' | 'east' | 'west';
type BoxOptions = {
    origin?: 'bottom' | 'top' | 'center';
    sides?: readonly BoxSide[];
    uv?: Partial<Record<BoxSide, readonly number[]>>;
};
declare function boxGeometry(w: number, h: number, d: number, o?: BoxOptions): Geometry;
declare function planeGeometry(w: number, d: number, u?: number, v?: number): Geometry;
declare function fanGeometry(apex: readonly number[], points: readonly (readonly number[])[]): Geometry;
declare function discGeometry(r: number, n?: number): Geometry;
type RoundOptions = {
    origin?: 'bottom' | 'center';
    uvScale?: number;
};
declare function cylinderGeometry(r: number, h: number, n?: number, o?: RoundOptions): Geometry;
declare function sphereGeometry(r: number, w?: number, h?: number, o?: RoundOptions): Geometry;
export { Geometry, computeVertexNormals, cylinderGeometry, sphereGeometry, RoundOptions, Face, BoxSide, BoxOptions, boxGeometry, planeGeometry, fanGeometry, discGeometry, };
