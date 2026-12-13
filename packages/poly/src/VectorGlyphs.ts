// SANS_STROKES: a built-in sans-serif drawn as strokes (polylines), for VectorFont. Upper
// case, digits and the common punctuation. Each glyph is an advance width and a list of
// polylines in design units: capitals stand from y = 0 (top) to y = 100 (the baseline),
// descenders reach about 112. Curves are built from integer sines (arc), so the points are
// the same everywhere.
import { fixedCos, fixedSin } from '@rosie-engine/core';

type Point = readonly [number, number];
// An advance width and polylines (one point alone is a dot).
type StrokeGlyph = { readonly advance: number; readonly strokes: readonly (readonly Point[])[] };

// Points on an ellipse (exported as strokeArc, for fonts of your own) around (cx, cy) from angle a0 to a1 in degrees, clockwise on the
// picture from east (90 is straight down), one point every 15 degrees or so.
function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): Point[] {
  const n = Math.max(2, Math.round(Math.abs(a1 - a0) / 15));
  const pts: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const a = Math.round(((a0 + ((a1 - a0) * i) / n) * 4096) / 360);
    pts.push([
      cx + Math.round((rx * fixedCos(a)) / 655.36) / 100,
      cy + Math.round((ry * fixedSin(a)) / 655.36) / 100,
    ]);
  }
  return pts;
}

const g = (advance: number, ...strokes: Point[][]): StrokeGlyph => ({ advance, strokes });
const dot = (x: number, y: number): Point[] => [[x, y]];

// The bowls of B, P and R: from (x, top) across and around to (x, bottom).
const bowl = (x: number, top: number, bottom: number, depth: number): Point[] => {
  const r = (bottom - top) / 2,
    cx = x + depth - r * 0.8;
  return [[x, top], [cx, top], ...arc(cx, top + r, r * 0.8, r, -90, 90), [x, bottom]];
};

const SANS_STROKES: Readonly<Record<string, StrokeGlyph>> = {
  A: g(
    66,
    [
      [8, 100],
      [33, 0],
      [58, 100],
    ],
    [
      [17, 64],
      [49, 64],
    ],
  ),
  B: g(
    64,
    [
      [10, 0],
      [10, 100],
    ],
    bowl(10, 0, 48, 36),
    bowl(10, 48, 100, 42),
  ),
  C: g(66, arc(36, 50, 27, 50, 40, 320)),
  D: g(68, [[10, 0], [26, 0], ...arc(26, 50, 32, 50, -90, 90), [10, 100], [10, 0]]),
  E: g(
    60,
    [
      [52, 0],
      [10, 0],
      [10, 100],
      [52, 100],
    ],
    [
      [10, 50],
      [44, 50],
    ],
  ),
  F: g(
    58,
    [
      [52, 0],
      [10, 0],
      [10, 100],
    ],
    [
      [10, 50],
      [44, 50],
    ],
  ),
  G: g(68, [...arc(36, 50, 27, 50, 320, 0), [40, 50]]),
  H: g(
    66,
    [
      [10, 0],
      [10, 100],
    ],
    [
      [56, 0],
      [56, 100],
    ],
    [
      [10, 50],
      [56, 50],
    ],
  ),
  I: g(28, [
    [14, 0],
    [14, 100],
  ]),
  J: g(52, [[42, 0], ...arc(25, 72, 17, 28, 0, 180)]),
  K: g(
    62,
    [
      [10, 0],
      [10, 100],
    ],
    [
      [54, 0],
      [10, 58],
    ],
    [
      [25, 43],
      [56, 100],
    ],
  ),
  L: g(56, [
    [10, 0],
    [10, 100],
    [50, 100],
  ]),
  M: g(78, [
    [10, 100],
    [10, 0],
    [39, 64],
    [68, 0],
    [68, 100],
  ]),
  N: g(66, [
    [10, 100],
    [10, 0],
    [56, 100],
    [56, 0],
  ]),
  O: g(72, arc(36, 50, 27, 50, 0, 360)),
  P: g(
    62,
    [
      [10, 100],
      [10, 0],
    ],
    bowl(10, 0, 54, 42),
  ),
  Q: g(72, arc(36, 50, 27, 50, 0, 360), [
    [42, 72],
    [64, 104],
  ]),
  R: g(
    64,
    [
      [10, 100],
      [10, 0],
    ],
    bowl(10, 0, 54, 42),
    [
      [32, 54],
      [56, 100],
    ],
  ),
  S: g(62, [...arc(31, 25, 21, 25, 320, 90), ...arc(31, 75, 23, 25, 270, 510)]),
  T: g(
    62,
    [
      [6, 0],
      [56, 0],
    ],
    [
      [31, 0],
      [31, 100],
    ],
  ),
  U: g(66, [[10, 0], ...arc(33, 70, 23, 30, 180, 0), [56, 0]]),
  V: g(64, [
    [8, 0],
    [32, 100],
    [56, 0],
  ]),
  W: g(86, [
    [8, 0],
    [26, 100],
    [43, 30],
    [60, 100],
    [78, 0],
  ]),
  X: g(
    62,
    [
      [10, 0],
      [52, 100],
    ],
    [
      [52, 0],
      [10, 100],
    ],
  ),
  Y: g(
    62,
    [
      [8, 0],
      [31, 52],
      [54, 0],
    ],
    [
      [31, 52],
      [31, 100],
    ],
  ),
  Z: g(62, [
    [10, 0],
    [52, 0],
    [10, 100],
    [52, 100],
  ]),
  0: g(60, arc(30, 50, 21, 50, 0, 360)),
  1: g(60, [
    [17, 18],
    [33, 0],
    [33, 100],
  ]),
  2: g(60, [...arc(30, 27, 20, 27, 195, 385), [9, 100], [52, 100]]),
  3: g(60, arc(29, 25, 19, 25, 210, 450), arc(29, 75, 22, 25, 270, 510)),
  4: g(60, [
    [41, 100],
    [41, 0],
    [7, 68],
    [54, 68],
  ]),
  5: g(60, [[50, 0], [15, 0], [12, 46], ...arc(30, 68, 21, 32, 240, 510)]),
  6: g(60, arc(30, 68, 21, 32, 0, 360), [
    [46, 4],
    [30, 10],
    [15, 30],
    [9, 62],
  ]),
  7: g(60, [
    [8, 0],
    [52, 0],
    [24, 100],
  ]),
  8: g(60, arc(30, 24, 18, 24, 0, 360), arc(30, 74, 21, 26, 0, 360)),
  9: g(60, arc(30, 32, 21, 32, 0, 360), [
    [51, 38],
    [45, 70],
    [30, 94],
    [14, 100],
  ]),
  '.': g(24, dot(12, 98)),
  ',': g(24, [
    [13, 94],
    [9, 112],
  ]),
  ':': g(24, dot(12, 36), dot(12, 98)),
  '!': g(
    24,
    [
      [12, 0],
      [12, 68],
    ],
    dot(12, 98),
  ),
  '?': g(56, [...arc(28, 24, 19, 24, 190, 450), [28, 70]], dot(28, 98)),
  "'": g(24, [
    [12, 0],
    [12, 24],
  ]),
  '"': g(
    36,
    [
      [11, 0],
      [11, 24],
    ],
    [
      [25, 0],
      [25, 24],
    ],
  ),
  '-': g(48, [
    [9, 58],
    [39, 58],
  ]),
  '+': g(
    56,
    [
      [8, 58],
      [48, 58],
    ],
    [
      [28, 38],
      [28, 78],
    ],
  ),
  '=': g(
    56,
    [
      [8, 44],
      [48, 44],
    ],
    [
      [8, 72],
      [48, 72],
    ],
  ),
  '/': g(50, [
    [42, 0],
    [8, 100],
  ]),
  '(': g(38, arc(38, 50, 22, 58, 240, 120)),
  ')': g(38, arc(0, 50, 22, 58, 300, 420)),
  '<': g(54, [
    [46, 30],
    [10, 58],
    [46, 86],
  ]),
  '>': g(54, [
    [8, 30],
    [44, 58],
    [8, 86],
  ]),
  '%': g(
    66,
    [
      [52, 0],
      [14, 100],
    ],
    arc(17, 18, 10, 16, 0, 360),
    arc(49, 82, 10, 16, 0, 360),
  ),
  _: g(60, [
    [4, 110],
    [56, 110],
  ]),
  '*': g(
    58,
    [
      [29, 10],
      [29, 50],
    ],
    [
      [12, 20],
      [46, 40],
    ],
    [
      [46, 20],
      [12, 40],
    ],
  ),
  '#': g(
    62,
    [
      [23, 10],
      [17, 90],
    ],
    [
      [45, 10],
      [39, 90],
    ],
    [
      [8, 36],
      [55, 36],
    ],
    [
      [6, 66],
      [53, 66],
    ],
  ),
  ' ': g(30),
};

export { SANS_STROKES, StrokeGlyph, arc as strokeArc };
