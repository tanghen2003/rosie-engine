// @ts-check
// One frame of the game. Phases:
//   title  wait for Start or Go
//   ready  the countdown
//   run    drive; every gate in its order gives time and wind; after the last the run is
//          done, and without time it is lost
//   done, lost   the skiff glides to a stop; Start begins again
// Returns what happened, for the presenter and the replay recorder.
import { RUN, WIND } from '../content/tuning.mjs';
import { GATES } from './course.mjs';
import { PAD } from './pad.mjs';
import { bump, caught, move, through } from './skiff.mjs';
import { newRun } from './state.mjs';

/**
 * @typedef {{ type: 'start' } | { type: 'go' } | { type: 'gate', number: number }
 *   | { type: 'lap' } | { type: 'bump' } | { type: 'caught' }
 *   | { type: 'end', done: boolean, frames: number }} GameEvent
 */
/** @typedef {import('./state.mjs').State} State */
/** @typedef {import('@rosie-engine/core').FrameInput} FrameInput */

const ALL_GATES = GATES.length * RUN.laps;

// The camera swings after the skiff's heading, but not round with a spin.
/** @param {State} s */
function follow(s) {
  if (s.phase === 'title') s.cam += 3;
  else if (s.skiff.spin === 0) s.cam += (((s.skiff.heading - s.cam + 2048) & 4095) - 2048) >> 3;
  s.cam &= 4095;
}

/** @param {State} s */
function leaveWake(s) {
  if (s.frame % 4) return;
  s.wake.unshift(s.skiff.x, s.skiff.z);
  s.wake.length -= 2;
}

/** @param {State} s @param {GameEvent[]} events */
function passGate(s, events) {
  s.gate++;
  s.time += RUN.gate;
  s.skiff.wind = Math.min(WIND.full, s.skiff.wind + WIND.gate);
  events.push({ type: 'gate', number: s.gate });
  if (s.gate === ALL_GATES) {
    s.phase = 'done';
    if (!s.best || s.runFrames < s.best) s.best = s.runFrames;
    events.push({ type: 'end', done: true, frames: s.runFrames });
  } else if (s.gate % GATES.length === 0) events.push({ type: 'lap' });
}

/** @param {State} s @param {FrameInput} input @param {GameEvent[]} events */
function run(s, input, events) {
  const k = s.skiff,
    { x, z } = k;
  s.runFrames++;
  s.time--;
  move(k, input);
  const passed = through(k, x, z, GATES[s.gate % GATES.length]);
  if (bump(k)) {
    k.bumps++;
    events.push({ type: 'bump' });
  }
  if (caught(k, s.frame)) events.push({ type: 'caught' });
  if (passed) passGate(s, events);
  if (s.phase === 'run' && s.time <= 0) {
    s.phase = 'lost';
    events.push({ type: 'end', done: false, frames: s.runFrames });
  }
}

/** @param {State} s @param {FrameInput} input @returns {GameEvent[]} */
function step(s, input) {
  s.frame++;
  /** @type {GameEvent[]} */
  const events = [];
  if (s.phase === 'run') run(s, input, events);
  else if (s.phase === 'ready') {
    if (--s.timer <= 0) {
      s.phase = 'run';
      events.push({ type: 'go' });
    }
  } else {
    if (s.phase !== 'title') {
      move(s.skiff, { held: 0 });
      bump(s.skiff);
    }
    const again =
      s.phase === 'title' ? PAD.anyPressed(input, ['Start', 'Go']) : PAD.pressed(input, 'Start');
    if (again) {
      newRun(s);
      events.push({ type: 'start' });
    }
  }
  follow(s);
  leaveWake(s);
  return events;
}

export { step, ALL_GATES };
