// Moths: they fly in from either edge of the view at the child's height, bobbing, and
// knock fireflies out of the jar on contact. The child then blinks for a moment and cannot
// be hit again.
import { ANGLE_UNITS, FIXED_ONE, fixedSin } from '@rosie-engine/core';
import { MOTHS, PLAYER, SCREEN } from '../content/tuning.js';
import { GameEvent, PX, State, rand } from './state.js';
import { nightPart } from './night.js';
import { addFly } from './flies.js';

function spawnMoth(s: State) {
  const fromLeft = rand(s, 2) === 0;
  const speed = MOTHS.speed.min + rand(s, MOTHS.speed.range);
  s.moths.spawn(0, MOTHS.capacity - 1, {
    x: PX(fromLeft ? s.camX - MOTHS.width : s.camX + SCREEN.width),
    vx: fromLeft ? speed : -speed,
    lane: rand(s, MOTHS.lanes.length),
    bob: rand(s, ANGLE_UNITS),
    life: MOTHS.life,
  });
}

function moveMoth(s: State, i: number) {
  const m = s.moths.fields;
  m.x[i] = m.x[i]! + m.vx[i]!;
  m.bob[i] = (m.bob[i]! + MOTHS.bobStep) & (ANGLE_UNITS - 1);
  m.y[i] =
    PX(MOTHS.lanes[m.lane[i]!]!) + Math.trunc((fixedSin(m.bob[i]!) * PX(MOTHS.bob)) / FIXED_ONE);
  if (--m.life[i]! === 0) s.moths.despawn(i);
}

function touches(s: State, i: number): boolean {
  const b = PLAYER.hitBox;
  const left = Math.floor(s.player.x / PX(1)),
    top = Math.floor(s.player.y / PX(1)) - PLAYER.size;
  const mx = Math.floor(s.moths.fields.x[i]! / PX(1)),
    my = Math.floor(s.moths.fields.y[i]! / PX(1));
  return (
    mx + MOTHS.width > left + b.left &&
    mx < left + b.right &&
    my + MOTHS.height > top + b.top &&
    my < top + b.bottom
  );
}

// A hit: up to MOTHS.knock fireflies fly out of the jar in all directions.
function knock(s: State, events: GameEvent[]) {
  const lost = Math.min(s.caught, MOTHS.knock);
  s.caught -= lost;
  s.player.safe = PLAYER.safeFrames;
  const x = Math.floor(s.player.x / PX(1)) + 4,
    y = Math.floor(s.player.y / PX(1)) - 12;
  for (let n = 0; n < lost; n++) addFly(s, x, y, MOTHS.scatter.min + rand(s, MOTHS.scatter.range));
  events.push({ type: 'hit', lost });
}

function updateMoths(s: State, events: GameEvent[]) {
  const every = nightPart(s).mothEvery;
  if (every && ++s.mothTimer >= every) {
    s.mothTimer = 0;
    spawnMoth(s);
  }
  s.moths.forEachActive(0, MOTHS.capacity - 1, (i) => {
    moveMoth(s, i);
    if (s.moths.isActive(i) && !s.player.safe && touches(s, i)) knock(s, events);
  });
}

export { updateMoths };
