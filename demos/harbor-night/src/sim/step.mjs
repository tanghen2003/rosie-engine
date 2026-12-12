// @ts-check
// One frame of the game. Phases:
//   title   wait for Start or Action
//   play    move, let the guards act, pick up the manifest, save at checkpoints; leaving
//           through the gate with the manifest ends the run
//   caught  a short pause, then back to the last checkpoint
//   clear   the result; Start begins a new run
// Returns what happened, for the presenter, the sound and the replay recorder.
import { CELL_SHIFT, RUN } from '../content/tuning.mjs';
import { CHECKPOINTS, MANIFEST } from '../content/guards.mjs';
import { PAD } from './pad.mjs';
import { movePlayer } from './player.mjs';
import { followCamera } from './camera.mjs';
import { cellUnder } from './level.mjs';
import { newRun, retry } from './state.mjs';
import { updateGuards } from './guards.mjs';
import { hear, spotlight } from './awareness.mjs';

/**
 * @typedef {{ type: 'start' } | { type: 'exit', frames: number, detections: number }
 *   | { type: 'pickup' } | { type: 'checkpoint' } | { type: 'heard' } | { type: 'spotted' }
 *   | { type: 'alarm' } | { type: 'calm' } | { type: 'caught' } | { type: 'retry' }} GameEvent
 */
/** @typedef {import('./state.mjs').State} State */

// Picking up the manifest and reaching checkpoints; both save the run.
/** @param {State} s @param {GameEvent[]} events */
function collect(s, events) {
  const p = s.player,
    col = p.x >> CELL_SHIFT,
    row = p.y >> CELL_SHIFT;
  const save = (/** @type {number} */ index) => {
    s.checkpoint = { x: p.x, y: p.y, manifest: s.manifest, index };
    events.push({ type: 'checkpoint' });
  };
  if (!s.manifest && col === MANIFEST[0] && row === MANIFEST[1]) {
    s.manifest = true;
    events.push({ type: 'pickup' });
    if (!s.alarm) save(s.checkpoint.index);
  }
  CHECKPOINTS.forEach(([c, r], i) => {
    if (i > s.checkpoint.index && col === c && row === r && !s.alarm) save(i);
  });
}

/** The play phase. @param {State} s @param {import('@rosie-engine/core').FrameInput} input @param {GameEvent[]} events */
function play(s, input, events) {
  s.runFrames++;
  movePlayer(s.player, input);
  if (hear(s)) events.push({ type: 'heard' });
  if (spotlight(s) >= 0) events.push({ type: 'spotted' });
  const caught = updateGuards(s.guards, s.player);
  const alarm = s.guards.some((g) => g.mode === 'chase');
  if (alarm && !s.alarm) {
    s.detections++;
    events.push({ type: 'alarm' });
  } else if (!alarm && s.alarm) events.push({ type: 'calm' });
  s.alarm = alarm;
  collect(s, events);
  if (caught) {
    s.phase = 'caught';
    s.timer = RUN.caughtFrames;
    s.caught++;
    s.player.vx = s.player.vy = 0;
    events.push({ type: 'caught' });
  } else if (s.manifest && cellUnder(s.player.x, s.player.y)?.exit) {
    s.phase = 'clear';
    s.player.vx = s.player.vy = 0;
    events.push({ type: 'exit', frames: s.runFrames, detections: s.detections });
  }
}

/**
 * @param {State} s
 * @param {import('@rosie-engine/core').FrameInput} input
 * @returns {GameEvent[]}
 */
function step(s, input) {
  s.frame++;
  /** @type {GameEvent[]} */
  const events = [];
  if (s.phase === 'play') play(s, input, events);
  else if (s.phase === 'caught') {
    s.runFrames++;
    if (--s.timer <= 0) {
      retry(s);
      events.push({ type: 'retry' });
    }
  } else if (
    s.phase === 'title' ? PAD.anyPressed(input, ['Start', 'Action']) : PAD.pressed(input, 'Start')
  ) {
    newRun(s);
    events.push({ type: 'start' });
  }
  followCamera(s);
  return events;
}

export { step };
