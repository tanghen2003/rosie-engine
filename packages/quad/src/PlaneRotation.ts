// Rotation planes: a map turned in space and seen by the picture, as a floor, a wall or a
// spinning screen. The picture is a flat sheet: its pixel (h, v) is the point
//   start + lineStep * v + dotStep * h
// which is turned by the matrix about `center`, scaled from where `view` falls on the map
// and moved:
//   X = k * (A * (px - viewX) + B * (py - viewY) + C * (pz - viewZ))
//       + A * (viewX - centerX) + B * (viewY - centerY) + C * (viewZ - centerZ)
//       + centerX + moveX
// and Y the same with D, E and F. A scale k for each row gives perspective.
// Positions and the matrix are whole numbers with PLANE_ONE (1024) for one pixel or 1.0;
// scales have 65536 for 1.0.
import { fixedCos, fixedSin } from '@rosie-engine/core';
import { PlaneCells, PlaneLayer, PlaneMap, checkLayer, checkMap, whole } from './PlaneTypes.js';
import { mapPixel } from './PlaneScroll.js';

type Vec2 = readonly [x: number, y: number];
type Vec3 = readonly [x: number, y: number, z: number];

// Left out, the sheet is the map itself, unturned and full size.
type RotationView = {
  matrix?: readonly [a: number, b: number, c: number, d: number, e: number, f: number];
  start?: Vec3;
  lineStep?: Vec2;
  dotStep?: Vec2;
  view?: Vec3;
  center?: Vec3;
  move?: Vec2;
  scaleX?: number;
  scaleY?: number;
  // One scale per row for both directions, instead of scaleX and scaleY; null leaves the
  // row empty (the sky above a floor).
  lineScale?: ArrayLike<number | null>;
};

type RotationOptions = PlaneLayer &
  RotationView & {
    map: PlaneMap;
    cells: PlaneCells;
    // Past the map's edges: it repeats (the default), or nothing is drawn.
    outside?: 'repeat' | 'clear';
  };

const PLANE_ONE = 1024;
const SCALE_ONE = 65536;
const ROTATION_SIDE = 4096;
// The manuals' ranges: positions 13 bits before the point, the matrix 3, scales 7.
const POSITION_MAX = 8192 * PLANE_ONE,
  MATRIX_MAX = 8 * PLANE_ONE,
  SCALE_MAX = 128 * SCALE_ONE;

function checkRotation(o: RotationOptions, height: number): void {
  checkLayer(o);
  checkMap(o.map, o.cells, ROTATION_SIDE);
  for (const v of o.matrix ?? []) whole(v, 'matrix', -MATRIX_MAX, MATRIX_MAX);
  for (const k of ['start', 'lineStep', 'dotStep', 'view', 'center', 'move'] as const)
    for (const v of o[k] ?? []) whole(v, k, -POSITION_MAX, POSITION_MAX);
  whole(o.scaleX ?? SCALE_ONE, 'scaleX', -SCALE_MAX, SCALE_MAX);
  whole(o.scaleY ?? SCALE_ONE, 'scaleY', -SCALE_MAX, SCALE_MAX);
  const rows = o.lineScale;
  if (rows && rows.length !== height)
    throw new RangeError(`plane lineScale: ${rows.length} of ${height}`);
  if (o.outside !== undefined && o.outside !== 'repeat' && o.outside !== 'clear')
    throw new RangeError(`plane outside ${String(o.outside)}`);
}

const UNIT = [PLANE_ONE, 0, 0, 0, PLANE_ONE, 0] as const;
const ZERO = [0, 0, 0] as const;

// One map coordinate along row v: its value at the row's first pixel and its step, in 16.16
// map pixels. `m` is the matrix row (A, B, C or D, E, F) and `i` 0 for X, 1 for Y.
function along(o: RotationView, m: Vec3, i: 0 | 1, v: number, k: number): [number, number] {
  const start = o.start ?? ZERO,
    line = o.lineStep ?? [0, PLANE_ONE],
    dot = o.dotStep ?? [PLANE_ONE, 0],
    view = o.view ?? ZERO,
    center = o.center ?? ZERO;
  const turn = (x: number, y: number, z: number) =>
    Math.floor((m[0] * x + m[1] * y + m[2] * z) / PLANE_ONE);
  const from = turn(
    start[0] + line[0] * v - view[0],
    start[1] + line[1] * v - view[1],
    start[2] - view[2],
  );
  const at =
    turn(view[0] - center[0], view[1] - center[1], view[2] - center[2]) +
    center[i] +
    (o.move?.[i] ?? 0);
  // k has 16 bits after the point and positions 10; 16 of the 26 are kept.
  return [
    Math.floor((k * from) / PLANE_ONE) + at * 64,
    Math.floor((k * turn(dot[0], dot[1], 0)) / PLANE_ONE),
  ];
}

// Writes row y of the plane as RGBA colors, 0 where it is transparent.
function rotationLine(o: RotationOptions, y: number, lut: Int32Array, out: Int32Array): void {
  const k = o.lineScale ? o.lineScale[y] : undefined;
  if (k === null) {
    out.fill(0);
    return;
  }
  const { map, cells } = o,
    m = o.matrix ?? UNIT;
  const [x0, dx] = along(o, [m[0], m[1], m[2]], 0, y, k ?? o.scaleX ?? SCALE_ONE),
    [y0, dy] = along(o, [m[3], m[4], m[5]], 1, y, k ?? o.scaleY ?? SCALE_ONE);
  const w = map.width * map.size,
    h = map.height * map.size;
  if (o.outside === 'clear') {
    for (let i = 0, mx = x0, my = y0; i < out.length; i++, mx += dx, my += dy) {
      const inside = mx >= 0 && my >= 0 && mx < w * 65536 && my < h * 65536;
      out[i] = inside ? mapPixel(map, cells, lut, mx >> 16, my >> 16) : 0;
    }
    return;
  }
  // The map repeats, so its coordinates are kept below 2^28: 12 bits of pixels and 16 below.
  const wrapX = w * 65536 - 1,
    wrapY = h * 65536 - 1;
  let mx = wrap(x0, w),
    my = wrap(y0, h);
  const sx = wrap(dx, w),
    sy = wrap(dy, h);
  for (let i = 0; i < out.length; i++) {
    out[i] = mapPixel(map, cells, lut, mx >> 16, my >> 16);
    mx = (mx + sx) & wrapX;
    my = (my + sy) & wrapY;
  }
}

// A 16.16 value folded into 0 .. side pixels.
function wrap(v: number, side: number): number {
  const n = side * 65536;
  return ((v % n) + n) % n;
}

type PerspectiveView = {
  // The camera on the map (PLANE_ONE for a pixel) and where it looks (ANGLE_UNITS a turn,
  // clockwise; 0 looks up the map, to -y).
  x: number;
  y: number;
  angle: number;
  // The camera's height over the map and the focal length, in pixels.
  height: number;
  focal?: number;
  // The row of the horizon: the floor starts on the next one.
  horizon: number;
};

// A floor in perspective on a width x rows picture, to spread into a rotation plane's options.
function perspectivePlane(o: PerspectiveView, width: number, rows: number): RotationView {
  const focal = whole(o.focal ?? 256, 'focal', 1, 4096);
  whole(o.height, 'height', 1, 4096);
  whole(o.horizon, 'horizon', -4096, 4096);
  const cos = Math.round(fixedCos(o.angle) / 64),
    sin = Math.round(fixedSin(o.angle) / 64);
  return {
    matrix: [cos, -sin, 0, sin, cos, 0],
    start: [-(width >> 1) * PLANE_ONE, -focal * PLANE_ONE, 0],
    lineStep: [0, 0],
    move: [o.x, o.y],
    // Far rows stop at the largest scale.
    lineScale: Array.from({ length: rows }, (_, v) =>
      v > o.horizon
        ? Math.min(SCALE_MAX, Math.trunc((o.height * SCALE_ONE) / (v - o.horizon)))
        : null,
    ),
  };
}

export {
  PLANE_ONE,
  SCALE_ONE,
  RotationView,
  RotationOptions,
  PerspectiveView,
  perspectivePlane,
  checkRotation,
  rotationLine,
};
