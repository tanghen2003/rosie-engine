type ViewCorner = {
    x: number;
    y: number;
    z: number;
    r: number;
    g: number;
    b: number;
    u: number;
    v: number;
    fr: number;
    fg: number;
    fb: number;
};
declare function clipNear(poly: readonly ViewCorner[], near: number): ViewCorner[];
declare function split(f: readonly ViewCorner[]): ViewCorner[][];
export { ViewCorner, clipNear, split };
