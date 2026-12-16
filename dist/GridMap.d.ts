type CellTest<T> = (cell: T | null) => boolean;
type Body = {
    x: number;
    y: number;
};
declare class GridMap<T> {
    readonly cols: number;
    readonly rows: number;
    readonly cells: readonly T[];
    readonly cellShift: number;
    constructor(cols: number, rows: number, cells: readonly T[], cellShift: number);
    static fromRows<T>(rows: readonly string[], legend: Readonly<Record<string, T>>, cellShift: number): GridMap<T>;
    cellAt(col: number, row: number): T | null;
    cellUnder(x: number, y: number): T | null;
    find(test: (cell: T, col: number, row: number) => boolean): {
        col: number;
        row: number;
    } | null;
    private blockedAt;
    slide(body: Body, dx: number, dy: number, r: number, solid: CellTest<T>): void;
    lineClear(x0: number, y0: number, x1: number, y1: number, blocks: CellTest<T>, stepShift?: number): boolean;
    rayLength(x: number, y: number, angle: number, range: number, blocks: CellTest<T>, stepShift?: number): number;
    sightFan(x: number, y: number, facing: number, fov: number, range: number, rays: number, blocks: CellTest<T>, stepShift?: number): [number, number][];
}
export { GridMap, CellTest };
