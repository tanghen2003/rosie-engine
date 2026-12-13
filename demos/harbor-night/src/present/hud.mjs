// @ts-check
// Screen text in poly's smooth stroke font with a drop shadow, and the title, timer and result screens.
import { VectorFont, rgb15 } from '@rosie-engine/poly';

/** @typedef {import('@rosie-engine/poly').Framebuffer15} Framebuffer15 */

// The stroke font for text laid out at a scale: cap height 5 pixels a step (scale 1 is 7,
// so small text stays legible). Each size is made once, when first drawn.
/** @type {VectorFont[]} */
const FONTS = [];
const font = (/** @type {number} */ s) => (FONTS[s] ??= new VectorFont(s === 1 ? 7 : 5 * s));
const INK = rgb15(232, 236, 244),
  GOLD = rgb15(240, 196, 72);

/** Text at (x, y), scale s, with a drop shadow; x = 'center' centers it. */
const text = (
  /** @type {Framebuffer15} */ fb,
  /** @type {string} */ str,
  /** @type {number | 'center'} */ x,
  /** @type {number} */ y,
  s = 2,
  color = INK,
) => font(s).draw(fb, str, x, y, { color });
const textWidth = (/** @type {string} */ str, /** @type {number} */ s) => font(s).textWidth(str);

const clock = (/** @type {number} */ frames) => {
  const sec = Math.trunc(frames / 60);
  return `${Math.trunc(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

const RED = rgb15(244, 64, 48);

// The run's grade: by how often the harbour went on alert.
const rating = (/** @type {number} */ detections) =>
  detections === 0 ? 'GHOST' : detections <= 2 ? 'SHADOW' : 'LOUD';

/** @param {Framebuffer15} fb @param {import('../sim/state.mjs').State} s */
function playHud(fb, s) {
  text(fb, clock(s.runFrames), 8, 8, 2);
  const right = (/** @type {string} */ str, y, color) =>
    text(fb, str, fb.width - 8 - textWidth(str, 2), y, 2, color);
  if (s.manifest) right('MANIFEST', 8, GOLD);
  else if (s.runFrames < 240) text(fb, 'FIND THE MANIFEST', 'center', 24, 2);
  if (s.player.crouch) right('LOW', 22, INK);
  if (s.alarm && (s.frame >> 3) & 1) text(fb, 'ALERT', 'center', 8, 2, RED);
}

/** @param {Framebuffer15} fb @param {import('../sim/state.mjs').State} s */
function drawHud(fb, s) {
  if (s.phase === 'title') {
    fb.dim();
    text(fb, 'HARBOR NIGHT', 'center', 60, 4, GOLD);
    text(fb, 'TAKE THE MANIFEST', 'center', 100, 2);
    text(fb, 'LEAVE BY THE NORTH GATE', 'center', 116, 2);
    if ((s.frame >> 5) & 1) text(fb, 'PRESS ENTER', 'center', 160, 2);
  } else if (s.phase === 'play') playHud(fb, s);
  else if (s.phase === 'caught') {
    playHud(fb, s);
    fb.dim();
    text(fb, 'CAUGHT', 'center', 90, 4, RED);
    text(fb, 'BACK TO THE CHECKPOINT', 'center', 130, 2);
  } else {
    fb.dim();
    text(fb, 'OUT OF THE HARBOR', 'center', 50, 3, GOLD);
    text(fb, `TIME ${clock(s.runFrames)}`, 'center', 90, 2);
    text(fb, `ALERTS ${s.detections}   CAUGHT ${s.caught}`, 'center', 110, 2);
    text(fb, `RATING ${rating(s.detections)}`, 'center', 134, 3, GOLD);
    text(fb, 'ENTER: AGAIN', 'center', 180, 2);
  }
}

export { drawHud, text, clock, rating };
