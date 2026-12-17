// A whole grid level as meshes, built once: a floor tile for each low cell and a block for
// each tall one, with only the sides that no neighbour as tall covers. Faces that share a
// material share one mesh, so a level is a handful of meshes however many cells it has.
import { GridMap } from '@rosie-engine/core/world2d';
import { Face, Geometry } from './Geometry.js';
import { Group, Material, Mesh } from './Object3D.js';

// How one cell looks. height 0 is a floor tile (just a top at y = 0); more stands a block
// that tall. Each face's uv is u, v for its four corners (top from the north-west corner,
// sides from the top edge's left end seen from outside).
type CellLook = {
  height: number;
  top: Material;
  side?: Material; // default: the top's
  topUv?: readonly number[];
  sideUv?: readonly number[];
};

const SIDE_NORMALS = { south: [0, 0, -1], east: [1, 0, 0], west: [-1, 0, 0], north: [0, 0, 1] };

// The level's meshes, cells `size` world units square: column c, row r covers x from
// c * size and z from -r * size southward (rows run south, z runs north). `look` returns
// null for cells drawn some other way (water, holes); outside the map counts as height 0.
function gridMesh<T>(
  grid: GridMap<T>,
  size: number,
  look: (cell: T, col: number, row: number) => CellLook | null,
): Group {
  const parts = new Map<Material, { positions: number[][]; faces: Face[] }>();
  const add = (mat: Material, pts: number[][], normal: number[], uv?: readonly number[]) => {
    let p = parts.get(mat);
    if (!p) parts.set(mat, (p = { positions: [], faces: [] }));
    const base = p.positions.length;
    p.positions.push(...pts);
    p.faces.push(
      uv
        ? { idx: [base, base + 1, base + 2, base + 3], normal, uv }
        : { idx: [base, base + 1, base + 2, base + 3], normal },
    );
  };
  const heightAt = (col: number, row: number) => {
    const cell = grid.cellAt(col, row);
    return cell === null ? 0 : (look(cell, col, row)?.height ?? 0);
  };
  for (let row = 0; row < grid.rows; row++)
    for (let col = 0; col < grid.cols; col++) {
      const l = look(grid.cellAt(col, row)!, col, row);
      if (!l) continue;
      const x0 = col * size,
        x1 = x0 + size,
        zn = 0 - row * size, // not -row * size: row 0 would give -0
        zs = zn - size,
        y = -l.height;
      add(
        l.top,
        [
          [x0, y, zn],
          [x1, y, zn],
          [x1, y, zs],
          [x0, y, zs],
        ],
        [0, -1, 0],
        l.topUv,
      );
      if (!l.height) continue;
      const side = l.side ?? l.top;
      const sides: [keyof typeof SIDE_NORMALS, number, number, number[][]][] = [
        [
          'south',
          col,
          row + 1,
          [
            [x0, y, zs],
            [x1, y, zs],
            [x1, 0, zs],
            [x0, 0, zs],
          ],
        ],
        [
          'east',
          col + 1,
          row,
          [
            [x1, y, zs],
            [x1, y, zn],
            [x1, 0, zn],
            [x1, 0, zs],
          ],
        ],
        [
          'west',
          col - 1,
          row,
          [
            [x0, y, zn],
            [x0, y, zs],
            [x0, 0, zs],
            [x0, 0, zn],
          ],
        ],
        [
          'north',
          col,
          row - 1,
          [
            [x1, y, zn],
            [x0, y, zn],
            [x0, 0, zn],
            [x1, 0, zn],
          ],
        ],
      ];
      for (const [name, c, r, pts] of sides)
        if (heightAt(c, r) < l.height) add(side, pts, SIDE_NORMALS[name], l.sideUv);
    }
  const level = new Group();
  for (const [mat, p] of parts) level.add(new Mesh(new Geometry(p.positions, p.faces), mat));
  return level;
}

export { gridMesh, CellLook };
