// @ts-check
// One frame of the game. Phases:
//   title   wait for Start or Punch
//   intro   "ROUND n", then "FIGHT"
//   fight   both fighters act; a KO or the clock running out ends the round
//   end     the KO'd fighter falls, the winner celebrates, then the next round or the result
//   result  the match result; Start goes back to the title
// Returns what happened, for the presenter and the replay recorder.
import { MATCH } from '../content/tuning.mjs';
import { PAD } from './pad.mjs';
import {
  NO_COMMAND,
  control,
  isNeutral,
  physics,
  readMotion,
  separate,
  setMove,
} from './fighter.mjs';
import { ageSparks, attacks, shots } from './combat.mjs';
import { cpuCommand } from './cpu.mjs';
import { newMatch, newRound } from './state.mjs';

/** @typedef {import('./state.mjs').State} State */
/** @typedef {import('./fighter.mjs').Command} Command */
/** @typedef {import('@rosie-engine/core').FrameInput} FrameInput */
/**
 * @typedef {import('./combat.mjs').HitEvent | { type: 'start' } | { type: 'round', round: number }
 *   | { type: 'fight' } | { type: 'ko', winner: number } | { type: 'timeup', winner: number }
 *   | { type: 'match', winner: number } | { type: 'title' } | { type: 'special', who: number }} GameEvent
 */

// The player's command: the d-pad, and Punch after down, forward becomes the special.
/** @param {State} s @param {FrameInput} input @returns {Command} */
function playerCommand(s, input) {
  const f = s.fighters[0];
  /** @type {Command} */
  const cmd = {
    dx: PAD.axis(input, 'Left', 'Right'),
    up: PAD.held(input, 'Up'),
    down: PAD.held(input, 'Down'),
    press: '',
  };
  readMotion(f, cmd);
  if (PAD.pressed(input, 'Punch')) {
    cmd.press = f.motion === 3 ? 'special' : 'punch';
    if (f.motion === 3) [f.motion, f.motionTimer] = [0, 0];
  } else if (PAD.pressed(input, 'Kick')) cmd.press = 'kick';
  return cmd;
}

/** Both fighters move, then hits are found. @param {State} s @param {Command[]} cmds @param {GameEvent[]} events */
function act(s, cmds, events) {
  cmds.forEach((cmd, i) => {
    const before = s.fighters[i].move;
    control(s, i, cmd);
    if (s.fighters[i].move === 'special' && before !== 'special')
      events.push({ type: 'special', who: i });
  });
  physics(s, 0);
  physics(s, 1);
  separate(s);
  attacks(s, events);
  shots(s, events);
}

/** The round is over: winner 0, 1 or 2 for a draw. @param {State} s @param {number} winner */
function endRound(s, winner) {
  s.phase = 'end';
  s.timer = MATCH.endFrames;
  s.roundWinner = winner;
  s.shots = [];
  s.fighters.forEach((f) => f.hp === 0 && setMove(f, 'ko'));
}

/** @param {State} s @param {FrameInput} input @param {GameEvent[]} events */
function fight(s, input, events) {
  const cmd = playerCommand(s, input);
  if (s.freeze > 0) {
    // Frozen by a hit: only a pressed button is kept for later.
    s.freeze--;
    const f = s.fighters[0];
    if (cmd.press) [f.buf, f.bufTimer] = [cmd.press, MATCH.bufferFrames];
    return;
  }
  act(s, [cmd, cpuCommand(s)], events);
  for (const f of s.fighters) if (f.shownHp > f.hp) f.shownHp -= MATCH.drainStep;
  s.clock--;
  const [a, b] = s.fighters;
  if (a.hp === 0 || b.hp === 0) {
    const winner = a.hp === b.hp ? 2 : a.hp === 0 ? 1 : 0;
    endRound(s, winner);
    events.push({ type: 'ko', winner });
  } else if (s.clock <= 0) {
    const winner = a.hp === b.hp ? 2 : a.hp > b.hp ? 0 : 1;
    endRound(s, winner);
    s.timeUp = true;
    events.push({ type: 'timeup', winner });
  }
}

// After the round: falls finish, the winner celebrates, then wins are counted.
/** @param {State} s @param {GameEvent[]} events */
function end(s, events) {
  act(s, [NO_COMMAND, NO_COMMAND], []);
  for (const f of s.fighters) if (f.shownHp > f.hp) f.shownHp -= MATCH.drainStep;
  const w = s.fighters[s.roundWinner];
  if (s.timer === MATCH.endFrames - MATCH.winPose && w && isNeutral(w)) setMove(w, 'win');
  if (--s.timer > 0) return;
  s.fighters.forEach((f, i) => {
    if (s.roundWinner === i || s.roundWinner === 2) f.wins++;
  });
  const [a, b] = s.fighters.map((f) => f.wins >= MATCH.roundsToWin);
  if (a || b) {
    s.phase = 'result';
    s.timer = 0;
    s.matchWinner = a && b ? 2 : a ? 0 : 1;
    events.push({ type: 'match', winner: s.matchWinner });
  } else {
    newRound(s);
    events.push({ type: 'round', round: s.round });
  }
}

/** @param {State} s @param {FrameInput} input @returns {GameEvent[]} */
function step(s, input) {
  s.frame++;
  /** @type {GameEvent[]} */
  const events = [];
  const go = PAD.anyPressed(input, ['Start', 'Punch']);
  if (s.phase === 'title') {
    if (go) {
      newMatch(s);
      events.push({ type: 'start' }, { type: 'round', round: 1 });
    }
  } else if (s.phase === 'intro') {
    for (const f of s.fighters) f.mframe++;
    if (--s.timer <= 0) {
      s.phase = 'fight';
      events.push({ type: 'fight' });
    }
  } else if (s.phase === 'fight') fight(s, input, events);
  else if (s.phase === 'end') end(s, events);
  else if (++s.timer > MATCH.resultWait && go) {
    s.phase = 'title';
    events.push({ type: 'title' });
  }
  ageSparks(s);
  return events;
}

export { step, playerCommand };
