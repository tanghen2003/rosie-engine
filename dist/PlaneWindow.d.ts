import { PlaneWindowUse } from './PlaneTypes.js';
type PlaneSpan = {
    left: number;
    right: number;
};
type PlaneWindow = (PlaneSpan & {
    top?: number;
    bottom?: number;
}) | {
    lines: ArrayLike<PlaneSpan>;
};
declare function spanAt(w: PlaneWindow | null, y: number): PlaneSpan;
declare function checkWindow(w: PlaneWindow, height: number): void;
declare function checkWindowUse(u: PlaneWindowUse | undefined): void;
declare function coverLine(use: PlaneWindowUse, w0: PlaneSpan, w1: PlaneSpan, out: Uint8Array): void;
export { PlaneWindow, PlaneSpan, spanAt, checkWindow, checkWindowUse, coverLine };
