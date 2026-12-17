import { GridMap } from '@rosie-engine/core/world2d';
import { Group, Material } from './Object3D.js';
type CellLook = {
    height: number;
    top: Material;
    side?: Material;
    topUv?: readonly number[];
    sideUv?: readonly number[];
};
declare function gridMesh<T>(grid: GridMap<T>, size: number, look: (cell: T, col: number, row: number) => CellLook | null): Group;
export { gridMesh, CellLook };
