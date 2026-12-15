// A box against a world of square tiles. The game says which tiles count, by column and row
// (also outside the map, so it decides what the edges are):
//
//   const solid = (tx, ty) => tileAt(map, tx, ty) === ROCK;
//   const hit = moveBox(box, dx, dy, 8, solid);
//   if (hit.x) vx = 0;
//   if (hit.y) { onGround = hit.y > 0; vy = 0; }
//
// The box and the tile size are integers in the same unit. For a GridMap the test is
// (tx, ty) => isSolid(grid.cellAt(tx, ty)) and the size is 1 << grid.cellShift.
import { Rect2d, checkInt } from './Box2d.js';

type TileTest = (tx: number, ty: number) => boolean;
// The side that was stopped on each axis: -1 left or top, 1 right or bottom, 0 none.
type BoxHit = { x: -1 | 0 | 1; y: -1 | 0 | 1 };

const LIMIT = 1 << 30;

function check(box: Readonly<Rect2d>, size: number): void {
  checkInt(box.x, 'box x', -LIMIT, LIMIT);
  checkInt(box.y, 'box y', -LIMIT, LIMIT);
  checkInt(box.w, 'box width', 1, LIMIT);
  checkInt(box.h, 'box height', 1, LIMIT);
  checkInt(size, 'tile size', 1, LIMIT);
}

// Whether any tile under the box passes the test.
function boxTouchesTile(box: Readonly<Rect2d>, size: number, test: TileTest): boolean {
  check(box, size);
  const tx0 = Math.floor(box.x / size),
    tx1 = Math.floor((box.x + box.w - 1) / size),
    ty0 = Math.floor(box.y / size),
    ty1 = Math.floor((box.y + box.h - 1) / size);
  for (let ty = ty0; ty <= ty1; ty++)
    for (let tx = tx0; tx <= tx1; tx++) if (test(tx, ty)) return true;
  return false;
}

// How far of `d` the leading edge `lead` gets before a solid tile. Every line of tiles it
// enters is tested, across from..to; the line it starts in is not.
function sweep(
  lead: number,
  d: number,
  from: number,
  to: number,
  size: number,
  solid: (line: number, across: number) => boolean,
): number {
  const dir = Math.sign(d),
    last = Math.floor((lead + d) / size),
    k0 = Math.floor(from / size),
    k1 = Math.floor(to / size);
  for (let line = Math.floor(lead / size) + dir; (last - line) * dir >= 0; line += dir)
    for (let k = k0; k <= k1; k++)
      if (solid(line, k)) return (dir > 0 ? line * size - 1 : (line + 1) * size) - lead;
  return d;
}

// Moves the box by (dx, dy), x first and then y, stopping each axis flush against a solid
// tile. A move of any length stops at the first one, so fast boxes do not pass through
// walls. Tiles the box is already in do not hold it. `ledge` tiles stop only a box that
// comes down onto them: it passes through from below and from the sides. Changes `box`;
// returns what it hit.
function moveBox(
  box: Rect2d,
  dx: number,
  dy: number,
  size: number,
  solid: TileTest,
  ledge?: TileTest,
): BoxHit {
  check(box, size);
  checkInt(dx, 'dx', -LIMIT, LIMIT);
  checkInt(dy, 'dy', -LIMIT, LIMIT);
  const hit: BoxHit = { x: 0, y: 0 };
  if (dx) {
    const lead = dx > 0 ? box.x + box.w - 1 : box.x;
    const got = sweep(lead, dx, box.y, box.y + box.h - 1, size, solid);
    box.x += got;
    if (got !== dx) hit.x = dx > 0 ? 1 : -1;
  }
  if (dy) {
    const lead = dy > 0 ? box.y + box.h - 1 : box.y;
    const stops = (ty: number, tx: number) =>
      solid(tx, ty) || (dy > 0 && ledge !== undefined && ledge(tx, ty));
    const got = sweep(lead, dy, box.x, box.x + box.w - 1, size, stops);
    box.y += got;
    if (got !== dy) hit.y = dy > 0 ? 1 : -1;
  }
  return hit;
}

export { TileTest, BoxHit, boxTouchesTile, moveBox };
