// Windows: two areas of the picture, each a rectangle or a span for every row, that hide
// layers or keep them from being mixed. Edges belong to the window.
import { PlaneWindowUse } from './PlaneTypes.js';

type PlaneSpan = { left: number; right: number };
// A rectangle (all rows when top and bottom are left out), or one span per row; a span
// whose left is past its right is empty.
type PlaneWindow =
  (PlaneSpan & { top?: number; bottom?: number }) | { lines: ArrayLike<PlaneSpan> };

const EMPTY: PlaneSpan = { left: 1, right: 0 };

// The window's span on row y.
function spanAt(w: PlaneWindow | null, y: number): PlaneSpan {
  if (!w) return EMPTY;
  if ('lines' in w) return w.lines[y] ?? EMPTY;
  return y >= (w.top ?? 0) && y <= (w.bottom ?? Infinity) ? w : EMPTY;
}

function checkWindow(w: PlaneWindow, height: number): void {
  const spans = 'lines' in w ? Array.from(w.lines) : [w];
  if ('lines' in w && spans.length !== height)
    throw new RangeError(`plane window: ${spans.length} rows of ${height}`);
  for (const { left, right } of spans)
    if (!Number.isInteger(left) || !Number.isInteger(right))
      throw new RangeError(`plane window ${left}..${right}`);
}

function checkWindowUse(u: PlaneWindowUse | undefined): void {
  for (const v of [u?.w0, u?.w1])
    if (v !== undefined && v !== 'inside' && v !== 'outside')
      throw new RangeError(`plane window use ${String(v)}`);
  if (u?.logic !== undefined && u.logic !== 'or' && u.logic !== 'and')
    throw new RangeError(`plane window logic ${String(u.logic)}`);
}

// Marks with 1 the pixels of a row that `use` covers, given the two windows' spans there.
function coverLine(use: PlaneWindowUse, w0: PlaneSpan, w1: PlaneSpan, out: Uint8Array): void {
  const { w0: a, w1: b } = use,
    and = use.logic === 'and' && a !== undefined && b !== undefined;
  for (let x = 0; x < out.length; x++) {
    const p = a !== undefined && (x >= w0.left && x <= w0.right) === (a === 'inside');
    const q = b !== undefined && (x >= w1.left && x <= w1.right) === (b === 'inside');
    out[x] = (and ? p && q : p || q) ? 1 : 0;
  }
}

export { PlaneWindow, PlaneSpan, spanAt, checkWindow, checkWindowUse, coverLine };
