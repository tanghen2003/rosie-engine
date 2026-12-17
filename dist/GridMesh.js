import { Geometry } from './Geometry.js';
import { Group, Mesh } from './Object3D.js';
const SIDE_NORMALS = { south: [0, 0, -1], east: [1, 0, 0], west: [-1, 0, 0], north: [0, 0, 1] };
// The level's meshes, cells `size` world units square: column c, row r covers x from
// c * size and z from -r * size southward (rows run south, z runs north). `look` returns
// null for cells drawn some other way (water, holes); outside the map counts as height 0.
function gridMesh(grid, size, look) {
    const parts = new Map();
    const add = (mat, pts, normal, uv) => {
        let p = parts.get(mat);
        if (!p)
            parts.set(mat, (p = { positions: [], faces: [] }));
        const base = p.positions.length;
        p.positions.push(...pts);
        p.faces.push(uv
            ? { idx: [base, base + 1, base + 2, base + 3], normal, uv }
            : { idx: [base, base + 1, base + 2, base + 3], normal });
    };
    const heightAt = (col, row) => {
        const cell = grid.cellAt(col, row);
        return cell === null ? 0 : (look(cell, col, row)?.height ?? 0);
    };
    for (let row = 0; row < grid.rows; row++)
        for (let col = 0; col < grid.cols; col++) {
            const l = look(grid.cellAt(col, row), col, row);
            if (!l)
                continue;
            const x0 = col * size, x1 = x0 + size, zn = 0 - row * size, // not -row * size: row 0 would give -0
            zs = zn - size, y = -l.height;
            add(l.top, [
                [x0, y, zn],
                [x1, y, zn],
                [x1, y, zs],
                [x0, y, zs],
            ], [0, -1, 0], l.topUv);
            if (!l.height)
                continue;
            const side = l.side ?? l.top;
            const sides = [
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
                if (heightAt(c, r) < l.height)
                    add(side, pts, SIDE_NORMALS[name], l.sideUv);
        }
    const level = new Group();
    for (const [mat, p] of parts)
        level.add(new Mesh(new Geometry(p.positions, p.faces), mat));
    return level;
}
export { gridMesh };
