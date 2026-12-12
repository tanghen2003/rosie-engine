// The shape of the night: which part it is in (dusk, deep night, before dawn, the dawn
// swarm), and the swarms, when many fireflies gather on one lane and bob in step.
import { ANGLE_UNITS } from '@rosie-engine/core';
import { BURST, FLIES, NIGHT, ROUND, SWARM } from '../content/tuning.js';
import { GameEvent, Phase, State, rand } from './state.js';

type NightPart = { cap: number; spawnEvery: number; swarmEvery: number; mothEvery: number };

const PART_FRAMES = Math.ceil((ROUND.frames - BURST.frames) / NIGHT.length);

// The dawn swarm: the last BURST.frames of a night.
function isDawn(s: State): boolean {
  return s.phase === Phase.Play && s.timer <= BURST.frames;
}

// The rules of the current part of the night. The title screen uses dusk's.
function nightPart(s: State): NightPart {
  if (s.phase !== Phase.Play) return NIGHT[0]!;
  if (isDawn(s)) return BURST;
  const elapsed = ROUND.frames - s.timer;
  return NIGHT[Math.min(NIGHT.length - 1, Math.floor(elapsed / PART_FRAMES))]!;
}

// About one firefly in SWARM.joinOneIn moves to one lane, with nearly the same bob.
function gather(s: State) {
  const lane = rand(s, FLIES.lanes.length),
    bob = rand(s, ANGLE_UNITS),
    step = FLIES.bobStep.min + rand(s, FLIES.bobStep.range);
  const f = s.flies.fields;
  s.flies.forEachActive(0, FLIES.capacity - 1, (i) => {
    if (rand(s, SWARM.joinOneIn)) return;
    f.lane[i] = lane;
    f.bob[i] = (bob + rand(s, SWARM.spread)) & (ANGLE_UNITS - 1);
    f.bobStep[i] = step;
    f.settling[i] = 1;
  });
}

function updateNight(s: State, events: GameEvent[]) {
  if (s.phase !== Phase.Play) return;
  if (s.timer === BURST.frames) events.push({ type: 'dawn' });
  const every = nightPart(s).swarmEvery;
  if (!every || ++s.swarmTimer < every) return;
  s.swarmTimer = 0;
  gather(s);
  events.push({ type: 'swarm' });
}

export { NightPart, isDawn, nightPart, updateNight };
