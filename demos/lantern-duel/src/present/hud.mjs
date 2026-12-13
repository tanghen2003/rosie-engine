// @ts-check
// The screen over the 3D picture: health bars (fb.rect, with the red part that drains
// after a hit), portraits (sprites), names, round pips and the clock in poly's stroke
// font, and the title, round, KO and result texts.
import { VectorFont, rgb15, sprite } from '@rosie-engine/poly';
import { FIGHTERS } from '../content/fighters.mjs';
import { TEXTURES } from '../content/textures.mjs';
import { MATCH } from '../content/tuning.mjs';
import { texture } from './arena.mjs';

/** @typedef {import('@rosie-engine/poly').Framebuffer15} Framebuffer15 */
/** @typedef {import('../sim/state.mjs').State} State */

// The stroke font for text laid out at a scale: cap height 5 pixels a step (scale 1 is 7,
// so small text stays legible). Each size is made once, when first drawn.
/** @type {VectorFont[]} */
const FONTS = [];
const font = (/** @type {number} */ s) => (FONTS[s] ??= new VectorFont(s === 1 ? 7 : 5 * s));
const INK = rgb15(240, 236, 228),
  GOLD = rgb15(250, 200, 80),
  RED = rgb15(236, 60, 44),
  FRAME = rgb15(20, 16, 24),
  EMPTY = rgb15(60, 20, 24),
  LAG = rgb15(220, 64, 40),
  FULL = rgb15(244, 210, 80),
  LOW = rgb15(250, 120, 50),
  PIP_ON = rgb15(250, 200, 80),
  PIP_OFF = rgb15(50, 44, 56);
const FACES = TEXTURES.portraits.map(texture);

const BAR = { y: 10, w: 112, h: 8 };

/** Text at (x, y) at scale s; x = 'center' centers it. */
const text = (
  /** @type {Framebuffer15} */ fb,
  /** @type {string} */ str,
  /** @type {number | 'center'} */ x,
  /** @type {number} */ y,
  s = 2,
  color = INK,
) => font(s).draw(fb, str, x, y, { color });

// One fighter's corner: portrait, bar (draining toward the portrait), name and pips.
/** @param {Framebuffer15} fb @param {State} s @param {number} i */
function corner(fb, s, i) {
  const f = s.fighters[i],
    left = i === 0,
    bx = left ? 34 : fb.width - 34 - BAR.w;
  sprite(fb, FACES[i], left ? 4 : fb.width - 28, 4, { u: 4, v: 4, w: 24, h: 24, flipX: !left });
  fb.rect(bx - 1, BAR.y - 1, BAR.w + 2, BAR.h + 2, FRAME);
  fb.rect(bx, BAR.y, BAR.w, BAR.h, EMPTY);
  const lag = Math.trunc((f.shownHp * BAR.w) / MATCH.hp),
    hp = Math.trunc((f.hp * BAR.w) / MATCH.hp);
  const at = (/** @type {number} */ w) => (left ? bx : bx + BAR.w - w);
  fb.rect(at(lag), BAR.y, lag, BAR.h, LAG);
  fb.rect(at(hp), BAR.y, hp, BAR.h, f.hp * 4 < MATCH.hp ? LOW : FULL);
  fb.rect(at(hp), BAR.y, hp, 2, rgb15(255, 240, 170));
  const name = FIGHTERS[i].name;
  text(fb, name, left ? bx : bx + BAR.w - font(2).textWidth(name), 22, 2);
  for (let k = 0; k < MATCH.roundsToWin; k++) {
    const px = left ? bx + BAR.w - 8 - k * 10 : bx + 2 + k * 10;
    fb.rect(px, 23, 7, 7, FRAME);
    fb.rect(px + 1, 24, 5, 5, k < f.wins ? PIP_ON : PIP_OFF);
  }
}

/** @param {Framebuffer15} fb @param {State} s */
function fightHud(fb, s) {
  corner(fb, s, 0);
  corner(fb, s, 1);
  const secs = String(Math.trunc((s.clock + 59) / 60)).padStart(2, '0');
  text(fb, secs, 'center', 8, 3, s.clock < 600 && (s.frame >> 3) & 1 ? RED : INK);
}

/** The big words in the middle of a round. @param {Framebuffer15} fb @param {State} s */
function banner(fb, s) {
  if (s.phase === 'intro')
    if (s.timer > 40) text(fb, `ROUND ${s.round}`, 'center', 92, 4, GOLD);
    else text(fb, 'FIGHT', 'center', 88, 5, RED);
  if (s.phase !== 'end') return;
  const t = MATCH.endFrames - s.timer;
  if (t < 70) text(fb, s.timeUp ? 'TIME' : 'K.O.', 'center', 86, 5, s.timeUp ? GOLD : RED);
  else if (s.roundWinner === 2) text(fb, 'DRAW', 'center', 92, 4, GOLD);
  else text(fb, `${FIGHTERS[s.roundWinner].name} WINS`, 'center', 92, 4, GOLD);
}

/** @param {Framebuffer15} fb @param {State} s */
function titleScreen(fb, s) {
  fb.dim();
  text(fb, 'LANTERN DUEL', 'center', 54, 4, GOLD);
  text(fb, 'KESH  VS  VORA', 'center', 92, 2);
  text(fb, 'BEST OF THREE ROUNDS', 'center', 108, 2);
  text(fb, 'DOWN+FORWARD+PUNCH: THROW', 'center', 130, 1);
  if ((s.frame >> 5) & 1) text(fb, 'PRESS ENTER', 'center', 168, 2);
}

/** @param {Framebuffer15} fb @param {State} s */
function resultScreen(fb, s) {
  fb.dim();
  const w = s.matchWinner;
  text(
    fb,
    w === 2 ? 'DRAW GAME' : w === 0 ? 'YOU WIN' : 'YOU LOSE',
    'center',
    60,
    4,
    w === 0 ? GOLD : RED,
  );
  if (w !== 2) text(fb, `${FIGHTERS[w].name} TAKES THE MATCH`, 'center', 102, 2);
  const [a, b] = s.fighters;
  text(fb, `ROUNDS ${a.wins} - ${b.wins}`, 'center', 122, 2);
  if (s.timer > MATCH.resultWait && (s.frame >> 5) & 1) text(fb, 'PRESS ENTER', 'center', 170, 2);
}

/** @param {Framebuffer15} fb @param {State} s */
function drawHud(fb, s) {
  if (s.phase === 'title') return titleScreen(fb, s);
  if (s.phase === 'result') return resultScreen(fb, s);
  fightHud(fb, s);
  banner(fb, s);
}

export { drawHud };
