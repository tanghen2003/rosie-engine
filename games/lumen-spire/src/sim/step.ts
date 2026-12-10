// One logic frame: phase rules, then the climber, the view, spawning and objects.
import { FrameInput } from '@rosie-engine/core';
import { NES_PAD } from '@rosie-engine/nes';
import { FALL } from '../content/tuning.js';
import { Tower } from './tower.js';
import { GameEvent, Phase, State, score, setupRun } from './state.js';
import { movePlayer, tumble } from './player.js';
import { moveCamera, swallowed } from './camera.js';
import { spawnAhead, updateObjects } from './objects.js';

// Ends the run (once): the lantern falls and the best score is kept.
function fall(s: State, events: GameEvent[]) {
  if (s.phase !== Phase.Play) return;
  s.phase = Phase.Fallen;
  s.timer = FALL.frames;
  s.player.vy = -FALL.pop;
  s.best = Math.max(s.best, score(s));
  events.push({ type: 'fall', score: score(s) });
}

function start(s: State, events: GameEvent[], run: number) {
  if (run !== s.run) setupRun(s, run);
  s.phase = Phase.Play;
  events.push({ type: 'start', run });
}

function step(tower: Tower, s: State, input: FrameInput): GameEvent[] {
  const events: GameEvent[] = [];
  const go = NES_PAD.anyPressed(input, ['A', 'Start']);
  s.frame++;
  const prevFeet = s.player.y;
  switch (s.phase) {
    case Phase.Title:
      if (go) start(s, events, s.run);
      break;
    case Phase.Play:
      movePlayer(tower, s, input, events);
      moveCamera(s);
      if (swallowed(s)) fall(s, events);
      break;
    case Phase.Fallen:
      tumble(s);
      if (s.timer) s.timer--;
      else if (go) start(s, events, s.run + 1);
      break;
  }
  spawnAhead(tower, s);
  updateObjects({ s, events, prevFeet, fall: () => fall(s, events) });
  return events;
}

export { step, fall };
