// @ts-check
// The Wren glider: eight-way movement inside the play area, a stream of shots while Fire
// is held (wider with each power level, plus the lance pulse at the top level), and the
// bomb, which clears the bullets, hurts everything on screen and keeps the glider safe.
import { fixedVector } from '@rosie-engine/core';
import { BOMB, LANCE, PLAYER, SHOT, SUB, VIEW } from '../content/tuning.mjs';
import { PAD } from './pad.mjs';
import { freshPlayer } from './state.mjs';

/** @typedef {import('./state.mjs').State} State */
/** @typedef {import('@rosie-engine/core').FrameInput} FrameInput */

// Angles of the shots per power level (0 is straight ahead).
const VOLLEYS = [
  [],
  [0, 0],
  [0, 0, -150, 150],
  [0, 0, -150, 150, -320, 320],
  [0, 0, -150, 150, -320, 320],
];

const clamp = (/** @type {number} */ v, /** @type {number} */ lo, /** @type {number} */ hi) =>
  v < lo ? lo : v > hi ? hi : v;

/** @param {State} s */
function volley(s) {
  const p = s.player;
  VOLLEYS[s.level].forEach((a, i) => {
    const [vx, vy] = fixedVector(a, SHOT.speed);
    const dy = a === 0 ? (i & 1 ? 4 : -4) * SUB : 0;
    s.shots.push({ x: p.x + 14 * SUB, y: p.y + dy, vx, vy });
  });
}

/** @param {State} s @param {FrameInput} input @returns {boolean} whether a lance pulse fired */
function movePlayer(s, input) {
  const p = s.player;
  if (p.dead > 0) {
    if (--p.dead === 0) s.player = freshPlayer();
    return false;
  }
  const dx = PAD.axis(input, 'Left', 'Right'),
    dy = PAD.axis(input, 'Up', 'Down'),
    v = dx && dy ? (PLAYER.speed * 181) >> 8 : PLAYER.speed;
  p.x = clamp(p.x + dx * v, VIEW.left * SUB, VIEW.right * SUB);
  p.y = clamp(p.y + dy * v, VIEW.top * SUB, VIEW.bottom * SUB);
  p.tilt = clamp(p.tilt + (dy ? dy : -Math.sign(p.tilt)), -8, 8);
  if (p.inv > 0) p.inv--;
  if (p.beam > 0) p.beam--;
  if (p.cool > 0) p.cool--;
  let lance = false;
  if (PAD.held(input, 'Fire')) {
    if (p.cool === 0) {
      volley(s);
      p.cool = PLAYER.fireGap;
    }
    if (s.level >= 4 && ++p.lance >= LANCE.gap) {
      p.lance = 0;
      p.beam = LANCE.frames;
      lance = true;
    }
  }
  return lance;
}

// Moves the shots and drops those off the picture.
/** @param {State} s */
function moveShots(s) {
  s.shots = s.shots.filter((t) => {
    t.x += t.vx;
    t.y += t.vy;
    return t.x < (VIEW.w + 16) * SUB && t.y > -8 * SUB && t.y < (VIEW.h + 8) * SUB;
  });
}

// Whether the bomb goes off this frame: pressed, one in stock, the glider flying, and the
// last bomb over.
/** @param {State} s @param {FrameInput} input */
function wantsBomb(s, input) {
  return PAD.pressed(input, 'Bomb') && s.bombs > 0 && s.bombT === 0 && s.player.dead === 0;
}

/** @param {State} s */
function startBomb(s) {
  s.bombs--;
  s.bombT = BOMB.frames;
  s.flash = 14;
  s.player.inv = Math.max(s.player.inv, BOMB.frames + 30);
  s.score += s.bullets.length * BOMB.bulletScore;
  s.bullets = [];
}

export { movePlayer, moveShots, wantsBomb, startBomb, VOLLEYS };
