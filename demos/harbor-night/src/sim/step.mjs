// @ts-check
// One frame of the game. Title: wait for Start or Action. Play: move, then check the exit.
// Clear: wait for Start, then begin a new run. Returns what happened, for the presenter,
// the sound and the replay recorder.
import { PAD } from './pad.mjs';
import { movePlayer } from './player.mjs';
import { followCamera } from './camera.mjs';
import { cellUnder } from './level.mjs';
import { startPlayer } from './state.mjs';

/** @typedef {{ type: 'start' } | { type: 'exit', frames: number }} GameEvent */

/**
 * @param {import('./state.mjs').State} s
 * @param {import('@rosie-engine/core').FrameInput} input
 * @returns {GameEvent[]}
 */
function step(s, input) {
  s.frame++;
  /** @type {GameEvent[]} */
  const events = [];
  if (s.phase === 'title' || s.phase === 'clear') {
    const go =
      s.phase === 'title'
        ? PAD.anyPressed(input, ['Start', 'Action'])
        : PAD.pressed(input, 'Start');
    if (go) {
      if (s.phase === 'clear') s.player = startPlayer();
      s.phase = 'play';
      s.runFrames = 0;
      events.push({ type: 'start' });
    }
  } else {
    s.runFrames++;
    movePlayer(s.player, input);
    if (cellUnder(s.player.x, s.player.y)?.exit) {
      s.phase = 'clear';
      s.player.vx = s.player.vy = 0;
      events.push({ type: 'exit', frames: s.runFrames });
    }
  }
  followCamera(s);
  return events;
}

export { step };
