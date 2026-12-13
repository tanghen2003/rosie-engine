// @ts-check
// One frame of the game. Phases:
//   title     wait for Start or Fire
//   play      the stage clock runs (it stops while a boss is on screen), foes come in
//             from the script, everything moves and collides; beating the Tidewarden
//             clears the stage
//   continue  the last glider is lost: Start within the countdown carries on
//   over      game over; back to the title
//   clear     the stage clear tally; back to the title
// Returns what happened, for the presenter and the replay recorder.
import { CLEAR_BONUS, PLAYER, RUN } from '../content/tuning.mjs';
import { SPINDLE_AT, WARDEN_AT } from '../content/stage.mjs';
import { PAD } from './pad.mjs';
import { freshPlayer, initState, newRun } from './state.mjs';
import { movePlayer, moveShots, startBomb, wantsBomb } from './player.mjs';
import { moveFoes, moveItems, spawnFoes } from './foes.mjs';
import { startBoss, updateBoss } from './bosses.mjs';
import { ageBlasts, moveBullets } from './fire.mjs';
import { bombHits, checkPlayer, lanceHits, pickUp, shotsHit } from './collide.mjs';

/** @typedef {import('./state.mjs').State} State */
/** @typedef {import('./collide.mjs').GameEvent} GameEvent */
/** @typedef {import('@rosie-engine/core').FrameInput} FrameInput */

// The stage clock and the bosses' cues.
/** @param {State} s @param {GameEvent[]} events */
function advanceStage(s, events) {
  const ended = updateBoss(s);
  if (ended) {
    const kind = s.boss?.kind;
    s.bossDone |= kind === 'warden' ? 2 : 1;
    s.boss = null;
    if (kind === 'warden') return clearStage(s, events);
  }
  if (s.boss) return;
  s.t++;
  if (s.t === SPINDLE_AT && !(s.bossDone & 1)) startBoss(s, 'spindle');
  if (s.t === WARDEN_AT && !(s.bossDone & 2)) startBoss(s, 'warden');
  if (s.boss) events.push({ type: 'boss', kind: s.boss.kind });
  spawnFoes(s);
}

/** @param {State} s @param {GameEvent[]} events */
function clearStage(s, events) {
  const bonus = s.lives * CLEAR_BONUS.life + s.bombs * CLEAR_BONUS.bomb;
  s.score += bonus;
  s.hi = Math.max(s.hi, s.score);
  s.phase = 'clear';
  s.timer = RUN.clearFrames;
  s.bullets = [];
  events.push({ type: 'clear', score: s.score, bonus, continues: s.continues });
}

/** @param {State} s @param {FrameInput} input @param {GameEvent[]} events */
function play(s, input, events) {
  if (s.bombT > 0) s.bombT--;
  if (wantsBomb(s, input)) {
    startBomb(s);
    bombHits(s, events);
    events.push({ type: 'bomb' });
  }
  const lance = movePlayer(s, input);
  moveShots(s);
  advanceStage(s, events);
  if (s.phase !== 'play') return;
  moveFoes(s);
  moveBullets(s);
  moveItems(s);
  shotsHit(s, events);
  if (lance) lanceHits(s, events);
  pickUp(s, events);
  checkPlayer(s, events);
}

/** @param {State} s @param {FrameInput} input @param {GameEvent[]} events */
function continueScreen(s, input, events) {
  if (PAD.pressed(input, 'Start')) {
    s.phase = 'play';
    s.lives = PLAYER.lives;
    s.bombs = Math.max(s.bombs, PLAYER.bombs);
    s.continues++;
    s.player = freshPlayer();
    s.bullets = [];
    events.push({ type: 'continue' });
  } else if (--s.timer <= 0) {
    s.hi = Math.max(s.hi, s.score);
    s.phase = 'over';
    s.timer = RUN.overFrames;
    events.push({ type: 'over', score: s.score });
  }
}

// Back to the title, keeping the high score and the frame count.
/** @param {State} s */
function toTitle(s) {
  const t = initState(s.seed);
  Object.assign(s, { ...t, frame: s.frame, hi: s.hi });
}

/** @param {State} s @param {FrameInput} input @returns {GameEvent[]} */
function step(s, input) {
  s.frame++;
  /** @type {GameEvent[]} */
  const events = [];
  ageBlasts(s);
  if (s.flash > 0) s.flash--;
  if (s.phase === 'play') play(s, input, events);
  else if (s.phase === 'continue') continueScreen(s, input, events);
  else if (s.phase === 'title') {
    if (PAD.anyPressed(input, ['Start', 'Fire'])) {
      newRun(s);
      events.push({ type: 'start' });
    }
  } else {
    const late = s.phase === 'clear' ? RUN.clearFrames - 120 : RUN.overFrames - 60;
    if (--s.timer <= 0 || (s.timer < late && PAD.pressed(input, 'Start'))) toTitle(s);
  }
  return events;
}

export { step };
