// @ts-check
// Drawing one view of the gallery: the visitor's camera, a renderer for each ordering-table
// size (fixed when a PolyRenderer is made; the near-plane options are set per view), and
// the half-pixel path: the scene drawn at twice the size with twice the focal length, then
// every other pixel of every other row taken back. That puts corners on half pixels
// without blurring edges. The framebuffer's counts gather every view of the frame.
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
/** @typedef {{ back: number, near: number, off: number }} Counts faces left out, and why */

const FOCAL = 256,
  NEAR = 24;
const camera = new Camera({ focal: FOCAL, near: NEAR });
const renderers = new Map();
/** @type {Framebuffer15 | null} */
let big = null;

/** @param {Settings} o @returns {PolyRenderer} */
function rendererFor(o) {
  const key = `${o.buckets}/${o.zShift}`;
  let r = renderers.get(key);
  if (!r) renderers.set(key, (r = new PolyRenderer(o)));
  r.nearMode = o.near ?? 'drop';
  r.subdivideSize = o.subdivideSize ?? 64;
  r.subdivideLevels = o.subdivideLevels ?? 2;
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
  camera.position.set(eye[0], eye[1], eye[2]);
  camera.target.set(look[0], look[1], look[2]);
  return { eye, look };
}

// Draws the scene into the viewport of fb with the given settings, adding to fb's counts
// and to the counts of faces left out.
/**
 * @param {import('@rosie-engine/poly').Scene} scene @param {Settings} o
 * @param {Framebuffer15} fb @param {Viewport} vp @param {Counts} n
 */
function renderView(scene, o, fb, vp, n) {
  const r = rendererFor(o);
  fb.dither = o.dither !== false;
  if (!o.subpixel) r.render(scene, camera, fb, { viewport: vp });
  else {
    big ??= new Framebuffer15(fb.width * 2, fb.height * 2);
    big.dither = fb.dither;
    big.resetCounts();
    camera.focal = FOCAL * 2;
    r.render(scene, camera, big, {
      viewport: { x: vp.x * 2, y: vp.y * 2, w: vp.w * 2, h: vp.h * 2 },
    });
    camera.focal = FOCAL;
    sampleBack(big, fb, vp);
    fb.triangles += big.triangles;
    fb.filled += big.filled >> 2;
  }
  n.back += r.backFaces;
  n.near += r.nearFaces;
  n.off += r.offPicture;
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
