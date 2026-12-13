// @ts-check
// The panel over the picture, in poly's 3x5 pixel font (with a few more signs): the
// exhibit's number and title, live counters (triangles, pixels filled, faces culled), the
// mode and two lines on what it shows, and in split view a label over each half.
import { FONT_3X5, PixelFont, rgb15 } from '@rosie-engine/poly';
import { EXHIBITS } from '../content/exhibits.mjs';

/** @typedef {import('@rosie-engine/poly').Framebuffer15} Framebuffer15 */

const FONT = new PixelFont({
  ...FONT_3X5,
  '/': '..# ..# .#. #.. #..',
  '+': '... .#. ### .#. ...',
  '(': '.#. #.. #.. #.. .#.',
  ')': '.#. ..# ..# ..# .#.',
  ',': '... ... ... .#. #..',
  '=': '... ### ... ### ...',
});
const INK = rgb15(232, 236, 244),
  GOLD = rgb15(240, 200, 90),
  DIM = rgb15(150, 160, 180),
  LINE = rgb15(240, 200, 90);

/**
 * @param {Framebuffer15} fb @param {string} str @param {number} x @param {number} y
 * @param {number} [scale] @param {number} [color]
 */
const text = (fb, str, x, y, scale = 1, color = INK) => FONT.draw(fb, str, x, y, { scale, color });

// Halves the brightness of a band of rows: the panel's backing.
/** @param {Framebuffer15} fb @param {number} y0 @param {number} y1 */
function dimRows(fb, y0, y1) {
  const p = fb.pixels;
  for (let i = y0 * fb.width; i < y1 * fb.width; i++) p[i] = (p[i] >> 1) & 0x3def;
}

/**
 * @param {Framebuffer15} fb @param {import('../sim/state.mjs').State} s
 * @param {import('./view.mjs').Counts} n
 */
function drawHud(fb, s, n) {
  const ex = EXHIBITS[s.exhibit],
    mode = s.modes[s.exhibit],
    count = ex.modes.length,
    W = fb.width;
  dimRows(fb, 0, 14);
  dimRows(fb, 206, fb.height);
  text(fb, `${s.exhibit + 1}/${EXHIBITS.length} ${ex.title}`, 4, 2, 2, GOLD);
  const stats = `TRI ${n.triangles} PIX ${n.filled} CULL ${n.culled}`;
  text(fb, stats, W - 4 - FONT.textWidth(stats, 1), 5, 1, DIM);
  text(fb, `MODE ${mode + 1}/${count}: ${ex.modes[mode].name}`, 4, 209, 1, GOLD);
  const room = ex.room;
  text(fb, room, W - 4 - FONT.textWidth(room, 1), 209, 1, DIM);
  ex.modes[mode].text.forEach((line, k) => text(fb, line, 4, 219 + k * 9));
  if (!s.split) return;
  const half = W >> 1;
  fb.rect(half - 1, 14, 2, 192, LINE);
  text(fb, `A: ${ex.modes[mode].name}`, 4, 17, 1, GOLD);
  text(fb, `B: ${ex.modes[(mode + 1) % count].name}`, half + 4, 17, 1, GOLD);
}

export { drawHud, FONT };
