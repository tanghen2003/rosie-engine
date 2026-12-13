// @ts-check
// Screen text and panels in poly's smooth stroke font: the score line, lives, bombs and power
// level, the boss's hull bar, and the title, continue, game over and stage clear screens.
import { VectorFont, rgb15, sprite } from '@rosie-engine/poly';
import { BOMB, LEVEL_MAX, RUN, SPINDLE, WARDEN } from '../content/tuning.mjs';
import { ART } from './art.mjs';
import { quad } from './draw.mjs';

/** @typedef {import('@rosie-engine/poly').Framebuffer15} Framebuffer15 */
/** @typedef {import('../sim/state.mjs').State} State */

// The stroke font for text laid out at a scale: cap height 5 pixels a step (scale 1 is 7,
// so small text stays legible). Each size is made once, when first drawn.
/** @type {VectorFont[]} */
const FONTS = [];
const font = (/** @type {number} */ s) => (FONTS[s] ??= new VectorFont(s === 1 ? 7 : 5 * s));
const INK = rgb15(240, 236, 228),
  GOLD = rgb15(255, 196, 80),
  EMBER = rgb15(255, 110, 60),
  DARK = rgb15(20, 12, 24);

/** @param {Framebuffer15} fb @param {string} str @param {number | 'center'} x @param {number} y */
const text = (fb, str, x, y, scale = 2, color = INK) => font(scale).draw(fb, str, x, y, { color });
const pad = (/** @type {number} */ n, /** @type {number} */ w) => String(n).padStart(w, '0');

/** @param {Framebuffer15} fb @param {State} s */
function playHud(fb, s) {
  text(fb, `SCORE ${pad(s.score, 7)}`, 6, 5);
  text(fb, `HI ${pad(Math.max(s.hi, s.score), 7)}`, 196, 5, 2, GOLD);
  for (let i = 0; i < s.lives - 1; i++)
    sprite(fb, ART.wren, 6 + i * 22, 222, { w: 24, h: 16, v: 0 });
  for (let i = 0; i < s.bombs && i < BOMB.max; i++) sprite(fb, ART.itemB, 300 - i * 14, 222);
  text(fb, 'PWR', 120, 228, 2, EMBER);
  for (let i = 0; i < LEVEL_MAX; i++) fb.rect(144 + i * 9, 228, 7, 9, i < s.level ? EMBER : DARK);
  const b = s.boss;
  if (b && !b.out) {
    const max = b.kind === 'warden' ? WARDEN.hp : SPINDLE.hp;
    fb.rect(60, 17, 202, 5, DARK);
    fb.rect(61, 18, Math.trunc((200 * b.hp) / max), 3, (s.frame >> 2) & 1 && b.flash ? INK : EMBER);
  }
}

/** @param {Framebuffer15} fb @param {State} s */
function title(fb, s) {
  fb.dim();
  text(fb, 'CINDER TIDE', 'center', 46, 5, GOLD);
  text(fb, 'A GLIDER AGAINST THE SALT SEA ARMADA', 'center', 84, 2);
  quad(fb, ART.wren, 160, 130, (s.frame * 8) & 4095, 768);
  if ((s.frame >> 5) & 1) text(fb, 'PRESS ENTER', 'center', 172, 2, GOLD);
  text(fb, `HI ${pad(s.hi, 7)}`, 'center', 196, 2);
  text(fb, 'ARROWS MOVE  Z FIRE  X BOMB', 'center', 218, 2, EMBER);
}

/** @param {Framebuffer15} fb @param {State} s */
function continueScreen(fb, s) {
  fb.dim();
  text(fb, 'CONTINUE', 'center', 70, 4, GOLD);
  text(fb, String(Math.trunc(s.timer / 60)), 'center', 110, 6, EMBER);
  text(fb, 'PRESS ENTER', 'center', 170, 2);
}

/** @param {Framebuffer15} fb @param {State} s */
function clearScreen(fb, s) {
  const age = RUN.clearFrames - s.timer;
  if (age < 40) return;
  fb.dim(0, 40, fb.width, 150); // a band behind the text; the sea shows above and below
  text(fb, 'STAGE CLEAR', 'center', 50, 4, GOLD);
  if (age > 70) text(fb, `SCORE ${pad(s.score, 7)}`, 'center', 100, 2);
  if (age > 100) text(fb, `LIVES ${s.lives}  BOMBS ${s.bombs}`, 'center', 120, 2);
  if (age > 130) text(fb, `CONTINUES ${s.continues}`, 'center', 140, 2);
  if (age > 160) text(fb, 'THE TIDEWARDEN SINKS', 'center', 176, 2, EMBER);
}

/** @param {Framebuffer15} fb @param {State} s */
function drawHud(fb, s) {
  if (s.phase === 'title') return title(fb, s);
  playHud(fb, s);
  if (s.phase === 'continue') continueScreen(fb, s);
  else if (s.phase === 'over') {
    fb.dim();
    fb.dim();
    text(fb, 'GAME OVER', 'center', 90, 5, EMBER);
    text(fb, `SCORE ${pad(s.score, 7)}`, 'center', 140, 2);
  } else if (s.phase === 'clear') clearScreen(fb, s);
}

export { drawHud };
