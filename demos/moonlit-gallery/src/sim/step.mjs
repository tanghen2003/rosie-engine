// @ts-check
// One frame: the exhibit buttons (next, previous, mode, split view), then the walk. Walking
// into another bay makes its exhibit the current one. Returns what happened, for the
// presenter and the replay recorder.
import { EXHIBITS } from '../content/exhibits.mjs';
import { PAD } from './pad.mjs';
import { bayOf } from './level.mjs';
import { jumpTo } from './state.mjs';
import { moveCamera } from './walk.mjs';

/**
 * @typedef {{ type: 'exhibit', id: number } | { type: 'mode', id: number, mode: number }
 *   | { type: 'split', on: boolean }} GameEvent
 */
/** @typedef {import('./state.mjs').State} State */

const N = EXHIBITS.length;

/** @param {State} s @param {import('@rosie-engine/core').FrameInput} input @param {GameEvent[]} events */
function buttons(s, input, events) {
  const jump = PAD.pressed(input, 'Next') ? 1 : PAD.pressed(input, 'Prev') ? N - 1 : 0;
  if (jump) {
    jumpTo(s, (s.exhibit + jump) % N);
    events.push({ type: 'exhibit', id: s.exhibit });
  }
  if (PAD.pressed(input, 'Mode')) {
    const id = s.exhibit;
    s.modes[id] = (s.modes[id] + 1) % EXHIBITS[id].modes.length;
    events.push({ type: 'mode', id, mode: s.modes[id] });
  }
  if (PAD.pressed(input, 'Split')) {
    s.split = !s.split;
    events.push({ type: 'split', on: s.split });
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
  buttons(s, input, events);
  moveCamera(s.cam, input);
  const bay = bayOf(s.cam.x);
  if (bay !== s.exhibit) {
    s.exhibit = bay;
    events.push({ type: 'exhibit', id: bay });
  }
  return events;
}

export { step };
