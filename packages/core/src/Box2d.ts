// Boxes in a 2D world: integers in any one unit (pixels, subpixels), (x, y) the top-left
// corner. A box covers x .. x + w - 1 and y .. y + h - 1, so boxes that only share an edge
// do not overlap.

type Rect2d = { x: number; y: number; w: number; h: number };

function checkInt(v: number, name: string, min: number, max: number): number {
  if (!Number.isInteger(v) || v < min || v > max)
    throw new RangeError(`${name} ${v}: must be an integer in ${min}..${max}`);
  return v;
}

// Whether two boxes of at least 1 x 1 share any point.
function boxesOverlap(a: Readonly<Rect2d>, b: Readonly<Rect2d>): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export { Rect2d, boxesOverlap, checkInt };
