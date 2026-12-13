// @ts-check
// The panel over the picture, in poly's smooth stroke font: the exhibit's number and title,
// live counters (triangles, pixels filled, faces left out facing away, too near or off
// the picture), the
// mode and two lines on what it shows, and in split view a label over each half.
import { VectorFont, rgb15 } from '@rosie-engine/poly';
import { EXHIBITS } from '../content/exhibits.mjs';

/** @typedef {import('@rosie-engine/poly').Framebuffer15} Framebuffer15 */

// The stroke font for text laid out at a scale: cap height 5 pixels a step (scale 1 is 7,
// so small text stays legible). Each size is made once, when first drawn.
/** @type {VectorFont[]} */
const FONTS = [];
const font = (/** @type {number} */ s) => (FONTS[s] ??= new VectorFont(s === 1 ? 7 : 5 * s));
const INK = rgb15(232, 236, 244),
  GOLD = rgb15(240, 200, 90),
  DIM = rgb15(150, 160, 180),
  LINE = rgb15(240, 200, 90);

/**
 * @param {Framebuffer15} fb @param {string} str @param {number} x @param {number} y
 * @param {number} [scale] @param {number} [color]
 */
const text = (fb, str, x, y, scale = 1, color = INK) => font(scale).draw(fb, str, x, y, { color });

/**
 * @param {Framebuffer15} fb @param {import('../sim/state.mjs').State} s
 * @param {import('./view.mjs').Counts} n
 */
function drawHud(fb, s, n) {
  const ex = EXHIBITS[s.exhibit],
    mode = s.modes[s.exhibit],
    count = ex.modes.length,
    W = fb.width;
  fb.dim(0, 0, W, 14);
  fb.dim(0, 206, W, fb.height - 206);
  text(fb, `${s.exhibit + 1}/${EXHIBITS.length} ${ex.title}`, 4, 2, 2, GOLD);
  const stats = `TRI ${fb.triangles} PIX ${fb.filled} CULL ${n.back}/${n.near}/${n.off}`;
  text(fb, stats, W - 4 - font(1).textWidth(stats), 5, 1, DIM);
  text(fb, `MODE ${mode + 1}/${count}: ${ex.modes[mode].name}`, 4, 209, 1, GOLD);
  const room = ex.room;
  text(fb, room, W - 4 - font(1).textWidth(room), 209, 1, DIM);
  ex.modes[mode].text.forEach((line, k) => text(fb, line, 4, 219 + k * 9));
  if (!s.split) return;
  const half = W >> 1;
  fb.rect(half - 1, 14, 2, 192, LINE);
  text(fb, `A: ${ex.modes[mode].name}`, 4, 17, 1, GOLD);
  text(fb, `B: ${ex.modes[(mode + 1) % count].name}`, half + 4, 17, 1, GOLD);
}

export { drawHud, font };
