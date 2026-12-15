// @ts-check
// Turns a drawing into a plane's map and cells: alike characters are kept once.
import { planeChar } from '@rosie-engine/quad';

/**
 * @param {number} width in pixels @param {number} height
 * @param {8 | 16} size of a character
 * @param {(x: number, y: number) => number} color the color number (0 is clear) of a pixel
 * @param {number} [palette] of every character
 * @returns {{ map: import('@rosie-engine/quad').PlaneMap, cells: import('@rosie-engine/quad').PlaneCells }}
 */
function drawPlane(width, height, size, color, palette = 0) {
  /** @type {Map<string, number>} */
  const seen = new Map();
  /** @type {number[][]} */
  const cells = [];
  const across = width / size,
    down = height / size,
    each = (size / 8) * (size / 8);
  const chars = Uint32Array.from({ length: across * down }, (_, i) => {
    const x0 = (i % across) * size,
      y0 = Math.floor(i / across) * size;
    const dots = Array.from({ length: each * 64 }, (_, k) => {
      const cell = k >> 6;
      return color(x0 + (cell & 1) * 8 + (k & 7), y0 + (cell >> 1) * 8 + ((k >> 3) & 7));
    });
    const key = dots.join();
    let n = seen.get(key);
    if (n === undefined) {
      n = cells.length * each;
      seen.set(key, n);
      cells.push(dots);
    }
    return planeChar(n, { palette });
  });
  return {
    map: { width: across, height: down, size, chars },
    cells: { colors: 16, pixels: Uint8Array.from(cells.flat()) },
  };
}

export { drawPlane };
