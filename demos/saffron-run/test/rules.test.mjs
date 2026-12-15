// Saffron Run's rules: the course, speeds, gates, bumps, dust devils, losing, and the
// panel's switches, which change the picture and never the game.
import assert from 'node:assert/strict';
import { GATE, RUN, SKIFF, SUB, WIND, WORLD } from '../src/content/tuning.mjs';
import { TRAIL_HALF } from '../src/content/trail.mjs';
import { GATES, POSTS, THINGS, TRAIL, beside, fromTrail, gap, length } from '../src/sim/course.mjs';
import { devilAt } from '../src/sim/skiff.mjs';
import { initState, restoreState, snapshotState } from '../src/sim/state.mjs';
import { ALL_GATES, step } from '../src/sim/step.mjs';
import { PAD } from '../src/sim/pad.mjs';
import { createBot } from './bot.mjs';
import { play } from './play.mjs';

const hold = (...names) => ({ held: names.reduce((m, n) => m | PAD.bit(n), 0) });
const press = (name) => ({ ...hold(name), edges: [{ button: PAD.bit(name), down: true }] });
// A run that has just begun, with the skiff where it is wanted.
const running = (skiff = {}) => {
  const s = initState();
  Object.assign(s, { phase: 'run' });
  Object.assign(s.skiff, skiff);
  return s;
};
const at = ({ x, z }) => ({ x: x * SUB, z: z * SUB });
const drive = (s, frames, ...names) => {
  const events = [];
  for (let i = 0; i < frames; i++) events.push(...step(s, hold(...names)));
  return events;
};

// The course: nothing on the trail but the few stones put there, and room between posts.
assert.equal(gap(10, WORLD - 10), 20);
assert.equal(gap(WORLD - 10, 10), -20);
assert.equal(THINGS.length, 84);
const onTrail = THINGS.filter((t) => fromTrail(t.x, t.z) < TRAIL_HALF);
assert.equal(onTrail.length, 5);
for (const t of onTrail) assert.ok(fromTrail(t.x, t.z) > 30, 'room to pass on one side');
for (const p of POSTS) assert.ok(fromTrail(p.x, p.z) > TRAIL_HALF);
for (const p of TRAIL) assert.equal(fromTrail(p.x, p.z), 0);

// Title, countdown, go.
{
  const s = initState();
  assert.deepEqual(drive(s, 5), []);
  assert.deepEqual(step(s, press('Go')), [{ type: 'start' }]);
  const { x, z } = s.skiff;
  const events = drive(s, RUN.ready, 'Go');
  assert.deepEqual([events, s.phase], [[{ type: 'go' }], 'run']);
  assert.deepEqual([s.skiff.x, s.skiff.z, s.time], [x, z, RUN.time], 'no head start');
  assert.deepEqual(restoreState(snapshotState(s)), s);
}

// Top speeds: on the trail, on sand, with wind; braking stops it.
{
  const s = running();
  drive(s, 80, 'Go');
  assert.equal(s.skiff.speed, SKIFF.trail);
  drive(s, 60, 'Down');
  assert.equal(s.skiff.speed, 0);
  const open = running({ x: 0, z: 2000 * SUB, heading: 0 });
  drive(open, 60, 'Go');
  assert.equal(open.skiff.speed, SKIFF.sand);
  open.skiff.wind = 30;
  drive(open, 29, 'Wind');
  assert.ok(open.skiff.speed > SKIFF.trail && open.skiff.windy);
  drive(open, 250, 'Wind');
  assert.deepEqual([open.skiff.wind, open.skiff.windy, open.skiff.speed], [0, false, 0]);
}

// Steering: right is clockwise, the stick works like the buttons, nothing turns at rest.
{
  const turned = (input, speed = SKIFF.trail) => {
    const s = running({ heading: 0, speed });
    for (let i = 0; i < 12; i++) step(s, input);
    return gap(s.skiff.heading, 0);
  };
  assert.ok(turned(hold('Go', 'Right')) > 150);
  assert.ok(turned(hold('Go', 'Left')) < -150);
  assert.equal(turned({ ...hold('Go'), axes: [127] }), turned(hold('Go', 'Right')));
  assert.equal(turned(hold('Right'), 0), 0);
}

// A gate counts from its front, between its posts, and only in its turn.
{
  const before = (g, side = 0, turn = 0) => {
    const p = beside(
      { ...beside({ ...g, heading: g.heading - 1024 }, -20), heading: g.heading },
      side,
    );
    const heading = (g.heading + turn) & 4095;
    return running({ ...at(p), heading, speed: SKIFF.trail });
  };
  const s = before(GATES[0]);
  const events = drive(s, 12, 'Go');
  assert.deepEqual(events, [{ type: 'gate', number: 1 }]);
  assert.deepEqual([s.gate, s.skiff.wind, s.time], [1, WIND.gate, RUN.time + RUN.gate - 12]);
  assert.deepEqual(drive(before(GATES[1]), 12, 'Go'), [], 'not its turn');
  assert.deepEqual(drive(before(GATES[0], GATE.half + 60), 12, 'Go'), [], 'beside it');
  const back = before(GATES[0]);
  const g = GATES[0];
  Object.assign(back.skiff, at(beside({ ...g, heading: g.heading - 1024 }, 20)), {
    heading: (g.heading + 2048) & 4095,
  });
  assert.deepEqual(drive(back, 12, 'Go'), [], 'from behind');

  // The last gate of a lap, and of all.
  const lap = before(GATES[9]);
  lap.gate = 9;
  assert.deepEqual(
    drive(lap, 12, 'Go').map((e) => e.type),
    ['gate', 'lap'],
  );
  const last = before(GATES[9]);
  last.gate = ALL_GATES - 1;
  assert.deepEqual(
    drive(last, 12, 'Go').map((e) => e.type),
    ['gate', 'end'],
  );
  assert.equal(last.phase, 'done');
  assert.ok(last.best > 0);
  const { best } = last;
  assert.deepEqual(drive(last, 5, 'Go'), []);
  assert.deepEqual(step(last, press('Start')), [{ type: 'start' }]);
  assert.deepEqual([last.phase, last.gate, last.best], ['ready', 0, best]);
}

// Into a rock: it bumps, loses speed and is never inside it.
{
  const rock = THINGS.find((t) => t.kind === 'rock' && t.x > 200 && fromTrail(t.x, t.z) > 200);
  const s = running({ x: rock.x * SUB, z: (rock.z - 160) * SUB, heading: 0, speed: SKIFF.sand });
  let bumps = 0;
  for (let i = 0; i < 60; i++) {
    bumps += step(s, hold('Go')).filter((e) => e.type === 'bump').length;
    const d = length(gap(s.skiff.x >> 8, rock.x), gap(s.skiff.z >> 8, rock.z));
    assert.ok(d >= SKIFF.radius + rock.r - 2, `frame ${i}: ${d}`);
  }
  assert.ok(bumps >= 1);
  assert.equal(s.skiff.bumps, bumps);
}

// A dust devil spins it round, whole turns, and then leaves it alone for a while.
{
  const s = running();
  Object.assign(s.skiff, at(devilAt(0, s.frame + 1)), { heading: 500 });
  assert.deepEqual(
    step(s, hold()).map((e) => e.type),
    ['caught'],
  );
  const events = [];
  while (s.skiff.spin > 0) events.push(...step(s, hold()));
  assert.equal(s.skiff.heading, 500);
  assert.deepEqual(events, []);
  assert.ok(s.skiff.safe > 0);
}

// Standing still loses when the time is up.
{
  const r = play(createBot({ lazy: true }));
  assert.deepEqual(r.end, { type: 'end', done: false, frames: RUN.time });
}

// The switches: other pictures, the same game.
{
  const bot = play(createBot()).inputs.slice(0, 400);
  const plain = play(bot);
  for (const view of [
    ...['floor', 'land', 'clouds', 'sprites', 'hud', 'shimmer'].map((k) => ({ [k]: false })),
    { sail: 'mesh' },
    { sail: 'solid' },
  ]) {
    const r = play(bot, { view });
    assert.equal(r.states, plain.states);
    assert.notEqual(r.pictures, plain.pictures, JSON.stringify(view));
  }
}
console.log('PASS saffron-run rules');
