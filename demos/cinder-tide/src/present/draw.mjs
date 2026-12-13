// @ts-check
// Drawing helpers on poly's triangles: a sprite turned and scaled about its center (two
// textured triangles, as the 32-bit consoles drew big turning sprites), a rectangle mixed
// into the picture, and a vertical gouraud gradient.
import { fixedCos, fixedSin } from '@rosie-engine/core';
import { triangle } from '@rosie-engine/poly';

/** @typedef {import('@rosie-engine/poly').Framebuffer15} Framebuffer15 */
/** @typedef {import('@rosie-engine/poly').PolyTexture} PolyTexture */
/** @typedef {import('@rosie-engine/poly').SemiMode} SemiMode */

/** @param {number} x @param {number} y @param {number} u @param {number} v @param {number[]} c */
const vtx = (x, y, u, v, c) => ({ x, y, u, v, r: c[0], g: c[1], b: c[2] });
const PLAIN = [128, 128, 128];

/**
 * A texture centered on (cx, cy), turned by `angle` (ANGLE_UNITS) and scaled by
 * scale / 256. A color other than [128, 128, 128] tints it ('texture-shaded'); `semi`
 * mixes its semi-transparent texels into the picture.
 * @param {Framebuffer15} fb @param {PolyTexture} tex @param {number} cx @param {number} cy
 * @param {number} angle @param {number} scale @param {number[]} [color] @param {SemiMode} [semi]
 */
function quad(fb, tex, cx, cy, angle, scale, color = PLAIN, semi) {
  const c = fixedCos(angle),
    s = fixedSin(angle),
    hw = (tex.w * scale) >> 9,
    hh = (tex.h * scale) >> 9;
  const at = (
    /** @type {number} */ dx,
    /** @type {number} */ dy,
    /** @type {number} */ u,
    /** @type {number} */ v,
  ) => vtx(cx + ((dx * c - dy * s) >> 16), cy + ((dx * s + dy * c) >> 16), u, v, color);
  const a = at(-hw, -hh, 0, 0),
    b = at(hw, -hh, tex.w, 0),
    d = at(hw, hh, tex.w, tex.h),
    e = at(-hw, hh, 0, tex.h);
  const mode = color === PLAIN ? 'texture' : 'texture-shaded';
  triangle(fb, mode, a, b, d, tex, semi);
  triangle(fb, mode, a, d, e, tex, semi);
}

/**
 * A w x h rectangle of one color mixed into the picture (blend, add, subtract, quarter).
 * @param {Framebuffer15} fb @param {number} x @param {number} y @param {number} w @param {number} h
 * @param {number[]} color 8-bit [r, g, b] @param {SemiMode} semi
 */
function mix(fb, x, y, w, h, color, semi) {
  const a = vtx(x, y, 0, 0, color),
    b = vtx(x + w, y, 0, 0, color),
    c = vtx(x + w, y + h, 0, 0, color),
    d = vtx(x, y + h, 0, 0, color);
  triangle(fb, 'flat', a, b, c, undefined, semi);
  triangle(fb, 'flat', a, c, d, undefined, semi);
}

/**
 * A gouraud gradient from `top` to `bottom` colors over rows y0..y1.
 * @param {Framebuffer15} fb @param {number} y0 @param {number} y1 @param {number[]} top @param {number[]} bottom
 */
function gradient(fb, y0, y1, top, bottom) {
  const w = fb.width,
    a = vtx(0, y0, 0, 0, top),
    b = vtx(w, y0, 0, 0, top),
    c = vtx(w, y1, 0, 0, bottom),
    d = vtx(0, y1, 0, 0, bottom);
  triangle(fb, 'gouraud', a, b, c);
  triangle(fb, 'gouraud', a, c, d);
}

// a to b by t / 256, per channel.
/** @param {number[]} a @param {number[]} b @param {number} t */
const lerp = (a, b, t) => a.map((v, i) => v + (((b[i] - v) * t) >> 8));

export { quad, mix, gradient, lerp };
