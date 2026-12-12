// One logic frame: settings from host commands, phase rules, then the child, the view,
// the night, the fireflies, the moths and the sparks.
import { FrameInput } from '@rosie-engine/core';
import { NES_PAD } from '@rosie-engine/nes';
import { ROUND } from '../content/tuning.js';
import { GameEvent, Phase, State, applyCommands, setupRound } from './state.js';
import { movePlayer } from './player.js';
import { moveCamera } from './camera.js';
import { updateNight } from './night.js';
import { catchFlies, moveFlies, spawnFlies, updateSparks } from './flies.js';
import { updateMoths } from './moths.js';

const IDLE: FrameInput = { held: 0 };

function start(s: State, events: GameEvent[], round: number) {
  setupRound(s, round);
  s.phase = Phase.Play;
  events.push({ type: 'start', round });
}

// Ends the night (once): the best score is kept and the result screen waits a moment.
function endRound(s: State, events: GameEvent[]) {
  s.phase = Phase.Result;
  s.best = Math.max(s.best, s.caught);
  s.timer = ROUND.resultWait;
  s.moths.clear();
  events.push({ type: 'end', caught: s.caught });
}

function play(s: State, input: FrameInput, events: GameEvent[]) {
  movePlayer(s, input, events);
  moveCamera(s);
  updateNight(s, events);
  spawnFlies(s);
  moveFlies(s);
  catchFlies(s, events);
  updateMoths(s, events);
  if (--s.timer === 0) endRound(s, events);
}

function step(s: State, input: FrameInput): GameEvent[] {
  const events: GameEvent[] = [];
  applyCommands(s, input.commands);
  const go = NES_PAD.anyPressed(input, ['A', 'Start']);
  s.frame++;
  switch (s.phase) {
    case Phase.Title:
      moveCamera(s);
      spawnFlies(s);
      moveFlies(s);
      if (go) start(s, events, s.round);
      break;
    case Phase.Play:
      play(s, input, events);
      break;
    case Phase.Result:
      movePlayer(s, IDLE, events);
      moveFlies(s);
      if (s.timer) s.timer--;
      else if (go) start(s, events, s.round + 1);
      break;
  }
  updateSparks(s);
  return events;
}

export { step };
