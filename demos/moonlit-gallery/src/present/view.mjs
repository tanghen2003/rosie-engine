// @ts-check
// Drawing one view of the gallery: the visitor's camera, a renderer for each set of
// ordering-table and near-plane options (they are fixed when a PolyRenderer is made, so
// each set gets its own, made once), and the half-pixel path: the scene drawn at twice the
// size with twice the focal length, then every other pixel of every other row taken back.
// That puts corners on half pixels without blurring edges.
import { fixedCos, fixedSin } from '@rosie-engine/core';
import { Camera, Framebuffer15, PolyRenderer } from '@rosie-engine/poly';
import { EYE, SUB } from '../content/tuning.mjs';

/**
 * What one mode asks of the renderer; anything left out takes the default.
 * @typedef {{ near?: import('@rosie-engine/poly').NearMode, buckets?: number, zShift?: number,
 *   subdivideSize?: number, subdivideLevels?: number, dither?: boolean, subpixel?: boolean,
 *   lights?: import('@rosie-engine/poly').DirectionalLight[], ambient?: number[],
 *   fog?: import('@rosie-engine/poly').Fog | null, background?: number }} Settings
 */
/** @typedef {{ x: number, y: number, w: number, h: number }} Viewport */
/** @typedef {{ culled: number, triangles: number, filled: number }} Counts */

const FOCAL = 256,
  NEAR = 24;
const camera = new Camera({ focal: FOCAL, near: NEAR });
const camera2x = new Camera({ focal: FOCAL * 2, near: NEAR });
const renderers = new Map();
/** @type {Framebuffer15 | null} */
let big = null;

/** @param {Settings} o @returns {PolyRenderer} */
function rendererFor(o) {
  const key = [o.near, o.buckets, o.zShift, o.subdivideSize, o.subdivideLevels].join('/');
  let r = renderers.get(key);
  if (!r) renderers.set(key, (r = new PolyRenderer(o)));
  return r;
}

// Aims the camera from the visitor's state: eye height above its feet, looking along yaw
// and pitch. Returns the eye and the point looked at, in world units.
/** @param {import('../sim/state.mjs').Cam} c */
function aim(c) {
  const x = Math.trunc(c.x / SUB),
    z = -Math.trunc(c.y / SUB),
    cp = fixedCos(c.pitch) >> 4,
    sp = fixedSin(c.pitch) >> 4;
  const eye = [x, -EYE, z];
  const look = [
    x + ((((fixedSin(c.yaw) >> 4) * cp) >> 12) >> 4),
    -EYE + (sp >> 4),
    z + ((((fixedCos(c.yaw) >> 4) * cp) >> 12) >> 4),
  ];
  for (const cam of [camera, camera2x]) {
    cam.position.set(eye[0], eye[1], eye[2]);
    cam.target.set(look[0], look[1], look[2]);
  }
  return { eye, look };
}

// Draws the scene into the viewport of fb with the given settings, adding to the counts.
/**
 * @param {import('@rosie-engine/poly').Scene} scene @param {Settings} o
 * @param {Framebuffer15} fb @param {Viewport} vp @param {Counts} n
 */
function renderView(scene, o, fb, vp, n) {
  const r = rendererFor(o);
  fb.dither = o.dither !== false;
  if (!o.subpixel) {
    const t = fb.triangles,
      f = fb.filled;
    r.render(scene, camera, fb, { viewport: vp });
    n.triangles += fb.triangles - t;
    n.filled += fb.filled - f;
  } else {
    big ??= new Framebuffer15(fb.width * 2, fb.height * 2);
    big.dither = fb.dither;
    big.triangles = big.filled = 0;
    r.render(scene, camera2x, big, {
      viewport: { x: vp.x * 2, y: vp.y * 2, w: vp.w * 2, h: vp.h * 2 },
    });
    sampleBack(big, fb, vp);
    n.triangles += big.triangles;
    n.filled += big.filled >> 2;
  }
  n.culled += r.faces - r.drawn;
}

// Every other pixel of every other row of the double-size picture, into the viewport.
/** @param {Framebuffer15} src @param {Framebuffer15} dst @param {Viewport} vp */
function sampleBack(src, dst, vp) {
  const sp = src.pixels,
    dp = dst.pixels,
    sw = src.width,
    dw = dst.width;
  for (let y = vp.y; y < vp.y + vp.h; y++) {
    const s = 2 * y * sw,
      d = y * dw;
    for (let x = vp.x; x < vp.x + vp.w; x++) dp[d + x] = sp[s + 2 * x];
  }
}

export { aim, renderView, rendererFor, camera };
