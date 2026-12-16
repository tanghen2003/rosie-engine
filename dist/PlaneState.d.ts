import { ArrayBook, BookArray, SavedArray } from './ArrayBook.js';
import { ColorOffset } from './PlaneMix.js';
import { PerRow, PlaneCells, PlaneMap } from './PlaneTypes.js';
import { RotationOptions } from './PlaneRotation.js';
import { ScrollOptions } from './PlaneScroll.js';
import { SpriteOptions } from './PlaneSprites.js';
import { PlaneWindow } from './PlaneWindow.js';
type Named<T extends {
    map: PlaneMap;
    cells: PlaneCells;
}> = Omit<T, 'map' | 'cells'> & {
    map: Omit<PlaneMap, 'chars'> & {
        chars: string;
    };
    cells: Omit<PlaneCells, 'pixels'> & {
        pixels: string;
    };
};
type PlaneSnapshot = {
    width: number;
    height: number;
    colors: string;
    back: number | PerRow;
    backOffset: 'a' | 'b' | null;
    lineColor: number | PerRow;
    add: boolean;
    scrolls: (Named<ScrollOptions> | null)[];
    rotations: (Named<RotationOptions> | null)[];
    windows: (PlaneWindow | null)[];
    offsets: Record<'a' | 'b', ColorOffset>;
    sprites: SpriteOptions;
    arrays: SavedArray[];
};
declare function plain<T>(v: T): T;
declare function namePlane<T extends {
    map: PlaneMap;
    cells: PlaneCells;
}>(o: T, book: ArrayBook): Named<T>;
declare function findPlane<T extends {
    map: PlaneMap;
    cells: PlaneCells;
}>(n: Named<T>, book: ArrayBook): T;
declare function planeArrays(planes: readonly ({
    map: PlaneMap;
    cells: PlaneCells;
} | null)[]): BookArray[];
export { PlaneSnapshot, Named, plain, namePlane, findPlane, planeArrays };
