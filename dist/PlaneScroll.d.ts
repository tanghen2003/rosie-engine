import { PerRow, PlaneCells, PlaneLayer, PlaneMap } from './PlaneTypes.js';
type ScrollOptions = PlaneLayer & {
    map: PlaneMap;
    cells: PlaneCells;
    scrollX?: number;
    scrollY?: number;
    stepX?: number;
    stepY?: number;
    lineX?: PerRow;
    lineY?: PerRow;
    lineStepX?: PerRow;
    columnY?: PerRow;
};
declare function checkScroll(index: number, o: ScrollOptions, width: number, height: number): void;
declare function mapPixel(map: PlaneMap, cells: PlaneCells, lut: Int32Array, x: number, y: number): number;
declare function scrollLine(o: ScrollOptions, y: number, lut: Int32Array, out: Int32Array): void;
export { ScrollOptions, checkScroll, scrollLine, mapPixel };
