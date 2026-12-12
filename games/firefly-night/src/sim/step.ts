// One video frame: settings from host commands, then (unless it is a lag frame) one logic
// frame: phase rules, the child, the view, the night, the fireflies, the moths and the
// sparks. A lag frame changes nothing but the CPU budget; buttons pressed during it are
// kept for the next logic frame, the way a game that reads the pad in its NMI keeps them.
import { FrameInput, InputEdge, frameEdgeMasks } from '@rosie-engine/core';
import { NES_PAD } from '@rosie-engine/nes';
import { CPU, ROUND } from '../content/tuning.js';
import { GameEvent, Phase, State, applyCommands, setupRound } from './state.js';
import { movePlayer } from './player.js';
import { moveCamera, panCamera } from './camera.js';
import { updateNight } from './night.js';
import { catchFlies, moveFlies, spawnFlies, updateSparks } from './flies.js';
import { updateMoths } from './moths.js';
import { lagFrame } from './cpu.js';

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

// The input with the presses kept from lag frames added as edges.
function withKept(input: FrameInput, kept: number): FrameInput {
  if (!kept) return input;
  const edges: InputEdge[] = [...(input.edges ?? [])];
  for (let b = 1; b <= kept; b <<= 1) if (kept & b) edges.push({ button: b, down: true });
  return { ...input, held: input.held | kept, edges };
}

// Work that the next logic frame does once: scattering fireflies after a hit, a catch.
function extraWork(events: GameEvent[]): number {
  let n = 0;
  for (const e of events) n += e.type === 'hit' ? CPU.knock : e.type === 'catch' ? CPU.catch : 0;
  return n;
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
  s.extraCycles = extraWork(events);
}

function step(s: State, input: FrameInput): GameEvent[] {
  const events: GameEvent[] = [];
  applyCommands(s, input.commands);
  s.frame++;
  s.lag = s.phase === Phase.Play && lagFrame(s);
  if (s.lag) {
    s.lagFrames++;
    s.pendingPress |= frameEdgeMasks(input).pressed;
    return events;
  }
  input = withKept(input, s.pendingPress);
  s.pendingPress = 0;
  s.tick++;
  const go = NES_PAD.anyPressed(input, ['A', 'Start']);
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
  panCamera(s);
  updateSparks(s);
  return events;
}

export { step };
