// @ts-check
// Small geometry helpers for the exhibits: upright panels, a slab tilted up from the floor,
// and texture coordinates for every side of a box.
import { Geometry } from '@rosie-engine/poly';

/** @typedef {import('@rosie-engine/poly').BoxSide} BoxSide */

// An upright w x h rectangle standing on y = 0, facing south (toward -z), uv 0..u across
// and 0..v down. `colors` gives the top and bottom corner colors for vertexColors.
/**
 * @param {number} w @param {number} h @param {number} [u] @param {number} [v]
 * @param {number[][]} [colors] [top, bottom]
 */
function panel(w, h, u = 0, v = 0, colors) {
  const x0 = -(w >> 1),
    x1 = x0 + w;
  /** @type {import('@rosie-engine/poly').Face} */
  const face = { idx: [0, 1, 2, 3], normal: [0, 0, -1], uv: [0, 0, u, 0, u, v, 0, v] };
  if (colors) face.colors = [colors[0], colors[0], colors[1], colors[1]];
  return new Geometry(
    [
      [x0, -h, 0],
      [x1, -h, 0],
      [x1, 0, 0],
      [x0, 0, 0],
    ],
    [face],
  );
}

// A flat rectangle on y = 0 facing up, from (x0, z0) to (x1, z1), uv 0..u by 0..v. Unlike
// poly's planeGeometry its corners need not be centered.
/** @param {number} x0 @param {number} z0 @param {number} x1 @param {number} z1 @param {number} u @param {number} v */
function floorQuad(x0, z0, x1, z1, u, v) {
  return new Geometry(
    [
      [x0, 0, z1],
      [x1, 0, z1],
      [x1, 0, z0],
      [x0, 0, z0],
    ],
    [{ idx: [0, 1, 2, 3], normal: [0, -1, 0], uv: [0, 0, u, 0, u, v, 0, v] }],
  );
}

// A w-wide slab rising from the floor at z0 to height h at z1 (z1 > z0), facing up and south.
/** @param {number} w @param {number} h @param {number} z0 @param {number} z1 @param {number} u @param {number} v */
function ramp(w, h, z0, z1, u, v) {
  const x0 = -(w >> 1),
    x1 = x0 + w;
  return new Geometry(
    [
      [x0, -h, z1],
      [x1, -h, z1],
      [x1, 0, z0],
      [x0, 0, z0],
    ],
    [{ idx: [0, 1, 2, 3], normal: [0, -(z1 - z0), -h], uv: [0, 0, u, 0, u, v, 0, v] }],
  );
}

// The same uv on every side of a box: u, v for its four corners.
/** @param {number} u @param {number} v @returns {Partial<Record<BoxSide, number[]>>} */
function boxUv(u, v) {
  const uv = [0, 0, u, 0, u, v, 0, v];
  return { top: uv, bottom: uv, north: uv, south: uv, east: uv, west: uv };
}

export { panel, floorQuad, ramp, boxUv };
