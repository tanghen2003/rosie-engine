type Rect2d = {
    x: number;
    y: number;
    w: number;
    h: number;
};
declare function checkInt(v: number, name: string, min: number, max: number): number;
declare function boxesOverlap(a: Readonly<Rect2d>, b: Readonly<Rect2d>): boolean;
export { Rect2d, boxesOverlap, checkInt };
