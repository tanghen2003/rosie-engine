// Moonlit Gallery's rules on synthetic states: walking along the view, turning and tipping
// the view (with its limit), sliding along walls, walking into another bay, Next and Prev
// (with their wrap and the jump to each exhibit's pose), each exhibit's modes cycling back
// to the first, split view, and that a snapshot restores to an equal state.
import assert from 'node:assert/strict';
import { ANGLE_UNITS } from '@rosie-engine/core';
import { initState, jumpTo, restoreState, snapshotState } from '../src/sim/state.mjs';
import { step } from '../src/sim/step.mjs';
import { bayCenter, bayOf, poseOf } from '../src/sim/level.mjs';
import { EXHIBITS } from '../src/content/exhibits.mjs';
import { BAYS, CELL, CELL_SHIFT, SUB, WALK } from '../src/content/tuning.mjs';
import { PAD } from '../src/sim/pad.mjs';

let checks = 0;
const hold = (...names) => ({ held: names.reduce((m, n) => m | PAD.bit(n), 0) });
const press = (name) => ({ held: PAD.bit(name), edges: [{ button: PAD.bit(name), down: true }] });
const IDLE = { held: 0 };

// A visitor standing in the middle of bay b, facing `yaw`.
function standing(b, yaw = 0) {
  const s = initState();
  const [x, z] = bayCenter(b);
  Object.assign(s, { exhibit: b });
  Object.assign(s.cam, { x: x * SUB, y: -z * SUB, yaw, pitch: 0 });
  return s;
}

// Walking: forward goes along the view, back the other way, sideways to the right of it.
{
  const s = standing(4);
  const { x, y } = s.cam;
  step(s, hold('Up'));
  assert.deepEqual([s.cam.x, s.cam.y], [x, y - WALK.speed], 'facing north, forward is north');
  step(s, hold('Down'));
  assert.deepEqual([s.cam.x, s.cam.y], [x, y], 'and back returns');
  s.cam.yaw = ANGLE_UNITS / 4;
  step(s, hold('Up'));
  assert.deepEqual([s.cam.x, s.cam.y], [x + WALK.speed, y], 'facing east, forward is east');
  step(s, hold('StrafeR'));
  assert.deepEqual([s.cam.x, s.cam.y], [x + WALK.speed, y + WALK.strafe], 'to its right is south');
  checks += 4;
}

// Turning wraps round; tipping stops at the limit; the stick turns and walks too.
{
  const s = standing(4, 10);
  step(s, hold('Left'));
  assert.equal(
    s.cam.yaw,
    (10 - WALK.turn + ANGLE_UNITS) % ANGLE_UNITS,
    'turning left wraps below 0',
  );
  for (let k = 0; k < 100; k++) step(s, hold('LookDown'));
  assert.equal(s.cam.pitch, WALK.pitchMax, 'the view tips down no further than the limit');
  for (let k = 0; k < 200; k++) step(s, hold('LookUp'));
  assert.equal(s.cam.pitch, -WALK.pitchMax, 'nor up');
  const t = standing(4);
  const y = t.cam.y;
  step(t, { held: 0, axes: [0, -127] });
  assert.equal(t.cam.y, y - WALK.speed, 'stick up walks forward at full speed');
  step(t, { held: 0, axes: [127, 0] });
  assert.equal(t.cam.yaw, WALK.turn, 'stick right turns right');
  checks += 5;
}

// Walls: walking north stops flush against the north wall and slides along it.
{
  const s = standing(2);
  for (let k = 0; k < 200; k++) step(s, hold('Up'));
  assert.equal(s.cam.y, (1 << CELL_SHIFT) + WALK.radius, 'stopped flush against the north wall');
  s.cam.yaw = ANGLE_UNITS / 8; // north-east, into the wall at an angle
  const x = s.cam.x;
  step(s, hold('Up'));
  assert.ok(s.cam.x > x, 'slides east along the wall');
  assert.equal(s.cam.y, (1 << CELL_SHIFT) + WALK.radius, 'without entering it');
  checks += 3;
}

// Bays: the dividing wall stops a visitor away from the doorway; through the doorway the
// next bay's exhibit becomes current.
{
  const s = standing(2, ANGLE_UNITS / 4);
  for (let k = 0; k < 200; k++) step(s, hold('Up'));
  assert.equal(s.exhibit, 2, 'the wall between bays stops the visitor');
  const t = standing(2, ANGLE_UNITS / 4);
  t.cam.y = 7 * CELL * SUB; // the doorway rows are 6 and 7
  const events = [];
  for (let k = 0; k < 200; k++) events.push(...step(t, hold('Up')));
  assert.equal(t.exhibit, 3, 'through the doorway: the next exhibit');
  assert.deepEqual(
    events.filter((e) => e.type === 'exhibit'),
    [{ type: 'exhibit', id: 3 }],
  );
  assert.equal(bayOf(0), 0, 'the west wall counts as the first bay');
  assert.equal(bayOf(1 << 30), BAYS - 1, 'far east counts as the last');
  checks += 5;
}

// Next and Prev: wrap both ways, jump to the exhibit's pose, and keep each exhibit's mode.
{
  const s = initState();
  assert.deepEqual(s.cam, poseOf(0), 'starts at the first exhibit, posed');
  s.modes[1] = 1;
  let e = step(s, press('Prev'));
  assert.equal(s.exhibit, BAYS - 1, 'Prev from the first goes to the last');
  assert.deepEqual(e, [{ type: 'exhibit', id: BAYS - 1 }]);
  step(s, IDLE);
  step(s, press('Next'));
  step(s, IDLE);
  e = step(s, press('Next'));
  assert.equal(s.exhibit, 1, 'Next wraps past the last');
  assert.deepEqual(s.cam, poseOf(1), 'at the exhibit pose');
  assert.equal(s.modes[1], 1, 'its mode is kept');
  for (let i = 0; i < BAYS; i++) {
    const p = poseOf(i);
    assert.equal(bayOf(p.x), i, `exhibit ${i + 1}'s pose is inside its bay`);
  }
  step(s, hold('Next'));
  assert.equal(s.exhibit, 1, 'holding Next does not repeat');
  checks += 7 + BAYS;
}

// Modes: each exhibit's modes cycle and come back to the first; only the current exhibit's
// mode changes. Split view toggles.
{
  EXHIBITS.forEach((ex, i) => {
    const s = initState();
    jumpTo(s, i);
    const seen = [];
    for (let k = 0; k < ex.modes.length; k++) {
      const e = step(s, press('Mode'));
      step(s, IDLE);
      seen.push(s.modes[i]);
      assert.deepEqual(e, [{ type: 'mode', id: i, mode: s.modes[i] }]);
    }
    const want = ex.modes.map((_, k) => (k + 1) % ex.modes.length);
    assert.deepEqual(seen, want, `exhibit ${i + 1}: modes cycle`);
    assert.ok(
      s.modes.every((m, j) => j === i || m === 0),
      'other exhibits keep their modes',
    );
    checks += 2;
  });
  const s = initState();
  assert.deepEqual(step(s, press('Split')), [{ type: 'split', on: true }]);
  step(s, IDLE);
  assert.deepEqual(step(s, press('Split')), [{ type: 'split', on: false }]);
  checks += 2;
}

// Snapshots copy the state.
{
  const s = standing(5, 300);
  s.modes[5] = 1;
  const r = restoreState(snapshotState(s));
  assert.deepEqual(r, s);
  r.modes[5] = 0;
  assert.equal(s.modes[5], 1, 'the copy does not share arrays');
  checks += 2;
}

console.log(`PASS moonlit-gallery rules: ${checks} checks`);
