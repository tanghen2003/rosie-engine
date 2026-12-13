// @ts-check
// Drawing helpers: a sprite turned and scaled about its center (poly's transformSprite),
// a rectangle mixed into the picture (two flat triangles), and a vertical gouraud gradient.
import { transformSprite, triangle } from '@rosie-engine/poly';

/** @typedef {import('@rosie-engine/poly').Framebuffer15} Framebuffer15 */
/** @typedef {import('@rosie-engine/poly').PolyTexture} PolyTexture */
/** @typedef {import('@rosie-engine/poly').SemiMode} SemiMode */

/** @param {number} x @param {number} y @param {number} u @param {number} v @param {number[]} c */
const vtx = (x, y, u, v, c) => ({ x, y, u, v, r: c[0], g: c[1], b: c[2] });

/**
 * A texture centered on (cx, cy), turned by `angle` (ANGLE_UNITS) and scaled by
 * scale / 256. `color` tints it; `semi` mixes its semi-transparent texels into the
 * picture; `fill` draws it in one BGR555 color (with `semi`, every texel mixes).
 * @param {Framebuffer15} fb @param {PolyTexture} tex @param {number} cx @param {number} cy
 * @param {number} angle @param {number} scale @param {number[]} [color] @param {SemiMode} [semi]
 * @param {{ fill?: number, scaleY?: number }} [o] fill, and a separate scale / 256 for height
 */
function quad(fb, tex, cx, cy, angle, scale, color, semi, o = {}) {
  transformSprite(fb, tex, cx, cy, {
    angle,
    scaleX: scale << 4,
    scaleY: (o.scaleY ?? scale) << 4,
    color,
    semi,
    fill: o.fill,
  });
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
