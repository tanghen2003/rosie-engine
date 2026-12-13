// @ts-check
// The world behind the action, back to front: a gouraud sky that darkens from sunset to
// dusk as the stage goes on, the sun (an added glow), two cloud banks drawn half and half,
// far mesas that shimmer in the heat (each row shifted on its own), and the sea, whose
// rows scroll faster toward the bottom and ripple, with the sun's streak added on top.
import { fixedSin } from '@rosie-engine/core';
import { sprite, line } from '@rosie-engine/poly';
import { VIEW } from '../content/tuning.mjs';
import { WARDEN_AT } from '../content/stage.mjs';
import { ART } from './art.mjs';
import { gradient, lerp, quad } from './draw.mjs';

/** @typedef {import('@rosie-engine/poly').Framebuffer15} Framebuffer15 */

const H = VIEW.horizon;
const MESA_TOP = H - 64;
const SEA_ROWS = VIEW.h - H;

// How far the stage has gone, 0..256 (dusk deepens with it).
const dusk = (/** @type {number} */ t) => Math.min(256, Math.trunc((t * 256) / WARDEN_AT));

/** @param {Framebuffer15} fb @param {number} frame @param {number} t */
function sky(fb, frame, t) {
  const d = dusk(t);
  gradient(fb, 0, H, lerp([70, 44, 120], [14, 10, 44], d), lerp([255, 156, 96], [170, 60, 96], d));
  const sunY = H - 12 + (d >> 4);
  fb.setClip(0, 0, VIEW.w, H);
  quad(fb, ART.glow, 232, sunY, 0, 1024, lerp([90, 60, 40], [60, 24, 20], d), 'add');
  quad(fb, ART.glow, 232, sunY, 0, 320, lerp([255, 220, 160], [220, 120, 80], d), 'add');
  fb.resetClip();
  for (const [y, speed] of [
    [18, 3],
    [54, 2],
  ])
    sprite(fb, ART.cloud, 0, y, { u: (frame * speed) >> 2, w: VIEW.w, semi: 'blend' });
}

/** @param {Framebuffer15} fb @param {number} frame */
function mesas(fb, frame) {
  const off = frame >> 2;
  for (let row = 0; row < 64; row++) {
    const amp = row >> 4,
      wob = (fixedSin(frame * 48 + row * 330) * amp) >> 16;
    sprite(fb, ART.mesa, 0, MESA_TOP + row, { u: off + wob, v: row, w: VIEW.w, h: 1 });
  }
}

/** @param {Framebuffer15} fb @param {number} frame @param {number} t */
function sea(fb, frame, t) {
  const sunX = 232,
    d = dusk(t);
  for (let i = 0; i < SEA_ROWS; i++) {
    const y = H + i,
      v = Math.trunc((i * 64) / SEA_ROWS),
      wob = (fixedSin(frame * 64 + i * 500) * (1 + (i >> 4))) >> 16,
      off = (frame * (12 + i * 2)) >> 4;
    sprite(fb, ART.sea, 0, y, { u: off + wob, v, w: VIEW.w, h: 1 });
    // The sun's streak: wider toward the viewer, broken by the ripples.
    if (fixedSin(frame * 90 + i * 900) > -20000) {
      const half = 6 + (i >> 1) + (wob << 1),
        c = lerp([120, 70, 30], [70, 30, 30], d);
      line(fb, sunX - half + wob * 3, y, sunX + half + wob * 3, y, c, c, 'add');
    }
  }
}

/** @param {Framebuffer15} fb @param {number} frame @param {number} t */
function drawBackdrop(fb, frame, t) {
  sky(fb, frame, t);
  mesas(fb, frame);
  sea(fb, frame, t);
}

// Mist over everything: a low bank over the horizon (a quarter added) and a fast cloud
// layer near the top, drawn half and half.
/** @param {Framebuffer15} fb @param {number} frame */
function drawMist(fb, frame) {
  for (let k = 0; k < 4; k++)
    line(fb, 0, H - 2 + k, VIEW.w - 1, H - 2 + k, [180, 120, 140], [180, 120, 140], 'quarter');
  sprite(fb, ART.cloud, 0, -14, { u: frame * 3, w: VIEW.w, flipY: true, semi: 'blend' });
}

export { drawBackdrop, drawMist };
