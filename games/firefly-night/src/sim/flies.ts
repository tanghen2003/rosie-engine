// Fireflies: they rise out of the bushes near the view, drift along a lane while bobbing
// up and down, turn round at the edges (and now and then on their own), move smoothly to a
// new lane when a swarm calls, fade away once far from the view, and are caught by the jar.
// Sparks are the short flash left where one was caught.
import { ANGLE_UNITS, FIXED_ONE, fixedSin } from '@rosie-engine/core';
import { BUSHES, FLIES, SCREEN } from '../content/tuning.js';
import { GameEvent, PX, State, rand } from './state.js';
import { catchBox } from './player.js';
import { nightPart } from './night.js';

// Fireflies come out of bushes within this distance of the view's edges, and leave once
// farther than KEEP from its middle, so the night is busy where the child is.
const SPAWN_MARGIN = 32;
const KEEP = 160;

// The y (sub) a drifting firefly is at: its lane plus the bob.
function laneY(lane: number, bob: number): number {
  return PX(FLIES.lanes[lane]!) + Math.trunc((fixedSin(bob) * PX(FLIES.bob)) / FIXED_ONE);
}

function nearBushes(s: State): number[] {
  const near = BUSHES.filter(
    (c) => c * 8 >= s.camX - SPAWN_MARGIN && c * 8 < s.camX + SCREEN.width + SPAWN_MARGIN,
  );
  return near.length ? near : BUSHES;
}

// A new firefly at (x, y) px, heading for a random lane.
function addFly(s: State, x: number, y: number, speed: number) {
  s.flies.spawn(0, FLIES.capacity - 1, {
    x: PX(x),
    y: PX(y),
    vx: rand(s, 2) ? speed : -speed,
    lane: rand(s, FLIES.lanes.length),
    bob: rand(s, ANGLE_UNITS),
    bobStep: FLIES.bobStep.min + rand(s, FLIES.bobStep.range),
    settling: 1,
    glow: rand(s, FLIES.glowFrames),
  });
}

function spawnFlies(s: State) {
  const part = nightPart(s);
  if (s.spawnTimer > 0) s.spawnTimer--;
  else if (s.flies.count < part.cap) {
    const bushes = nearBushes(s);
    const bush = bushes[rand(s, bushes.length)]!;
    addFly(s, bush * 8 + 4, SCREEN.groundY - 16, FLIES.speed.min + rand(s, FLIES.speed.range));
    s.spawnTimer = part.spawnEvery;
  }
}

// Settling fireflies move toward their lane at FLIES.rise; the others follow it exactly.
function moveFly(s: State, i: number) {
  const f = s.flies.fields;
  f.glow[i] = (f.glow[i]! + 1) % FLIES.glowFrames;
  f.bob[i] = (f.bob[i]! + f.bobStep[i]!) & (ANGLE_UNITS - 1);
  const target = laneY(f.lane[i]!, f.bob[i]!);
  if (f.settling[i]) {
    const y = f.y[i]!;
    f.y[i] = y > target ? Math.max(target, y - FLIES.rise) : Math.min(target, y + FLIES.rise);
    if (f.y[i] === target) f.settling[i] = 0;
  } else f.y[i] = target;
  const x = f.x[i]! + f.vx[i]!;
  if (x < PX(FLIES.minX) || x > PX(FLIES.maxX) || rand(s, FLIES.turnOneIn) === 0)
    f.vx[i] = -f.vx[i]!;
  else f.x[i] = x;
  const middle = s.camX + SCREEN.width / 2;
  if (Math.abs(Math.floor(f.x[i]! / PX(1)) - middle) > KEEP) s.flies.despawn(i);
}

function moveFlies(s: State) {
  s.flies.forEachActive(0, FLIES.capacity - 1, (i) => moveFly(s, i));
}

// Catches every firefly whose box overlaps the jar's.
function catchFlies(s: State, events: GameEvent[]) {
  const [l, t, r, b] = catchBox(s);
  const f = s.flies.fields;
  s.flies.forEachActive(0, FLIES.capacity - 1, (i) => {
    const x = Math.floor(f.x[i]! / PX(1)),
      y = Math.floor(f.y[i]! / PX(1));
    if (x + FLIES.size - 1 <= l || x + 1 >= r || y + FLIES.size - 1 <= t || y + 1 >= b) return;
    s.flies.despawn(i);
    s.caught++;
    s.sparks.spawn(0, FLIES.sparkCapacity - 1, { x: PX(x), y: PX(y), t: FLIES.sparkFrames });
    events.push({ type: 'catch', x, y });
  });
}

function updateSparks(s: State) {
  const k = s.sparks.fields;
  s.sparks.forEachActive(0, FLIES.sparkCapacity - 1, (i) => {
    k.y[i] = k.y[i]! - PX(1) / 2;
    if (--k.t[i]! === 0) s.sparks.despawn(i);
  });
}

export { laneY, addFly, spawnFlies, moveFlies, catchFlies, updateSparks };
