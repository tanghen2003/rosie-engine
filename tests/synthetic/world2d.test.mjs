// core/world2d: box overlap, moving a box through solid tiles (against a one-unit-at-a-time
// reference), camera regions, pans and shake. GridMap is also tested in poly.test.mjs and
// following in render2d-camera.test.mjs, through the names those packages keep.
import assert from 'node:assert/strict';
import { randomBelow, seedRandom, stateHash } from '@rosie-engine/core';
import * as world from '@rosie-engine/core/world2d';
import * as render2d from '@rosie-engine/render2d';
import * as poly from '@rosie-engine/poly';

const {
  boxesOverlap,
  boxTouchesTile,
  moveBox,
  GridMap,
  camera2d,
  clampCamera,
  panCamera,
  regionAt,
  cameraShake,
  startShake,
  stepShake,
  shakeOffset,
} = world;

let checks = 0;
const eq = (a, b, m) => (assert.deepStrictEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, m) => (assert.throws(f, m), checks++);
const box = (x, y, w, h) => ({ x, y, w, h });

// The packages that had these helpers first still export the same objects.
for (const name of ['camera2d', 'followCamera', 'clampCamera', 'parallax'])
  ok(render2d[name] === world[name], name);
ok(poly.GridMap === GridMap, 'GridMap');

// ---- boxesOverlap ----
eq(boxesOverlap(box(0, 0, 4, 4), box(3, 3, 4, 4)), true);
eq(boxesOverlap(box(0, 0, 4, 4), box(4, 0, 4, 4)), false, 'sharing an edge is not overlapping');
eq(boxesOverlap(box(0, 0, 4, 4), box(0, 4, 4, 4)), false);
eq(boxesOverlap(box(-5, -5, 20, 20), box(0, 0, 1, 1)), true, 'one inside the other');

// ---- moveBox ----
const ROWS = ['........', '...#....', '........', '########'];
const solid = (tx, ty) => tx < 0 || tx > 7 || ROWS[ty]?.[tx] === '#';
{
  const b = box(8, 8, 6, 8);
  eq(moveBox(b, 3, 0, 8, solid), { x: 0, y: 0 });
  eq(b, box(11, 8, 6, 8));
  eq(moveBox(b, 100, 0, 8, solid), { x: 1, y: 0 }, 'a long move stops at the first wall');
  eq(b, box(18, 8, 6, 8));
  eq(moveBox(b, -100, 100, 8, solid), { x: -1, y: 1 }, 'both axes');
  eq(b, box(0, 16, 6, 8), 'flush with the side and the floor');
  eq(moveBox(b, 0, 1, 8, solid), { x: 0, y: 1 }, 'resting on the floor');
  eq(moveBox(b, 0, 0, 8, solid), { x: 0, y: 0 });
  const under = box(24, 16, 8, 8);
  eq(moveBox(under, 0, -5, 8, solid), { x: 0, y: -1 }, 'a ceiling');
  eq(under.y, 16);
  const stuck = box(26, 8, 4, 4);
  eq(moveBox(stuck, 20, 0, 8, solid), { x: 0, y: 0 }, 'a tile it starts in does not hold it');
  eq(stuck.x, 46);
  throws(() => moveBox(box(0.5, 0, 1, 1), 1, 0, 8, solid), /box x/);
  throws(() => moveBox(box(0, 0, 0, 1), 1, 0, 8, solid), /box width/);
  throws(() => moveBox(box(0, 0, 1, 1), 0.5, 0, 8, solid), /dx/);
  throws(() => moveBox(box(0, 0, 1, 1), 1, 0, 0, solid), /tile size/);
}

// Random maps, boxes and moves against a mover that goes one unit at a time.
{
  const random = { state: seedRandom(7) };
  const int = (n) => randomBelow(random, 'state', n);
  const walk = (b, axis, d, size, test) => {
    for (let i = 0; i < Math.abs(d); i++) {
      b[axis] += Math.sign(d);
      if (!boxTouchesTile(b, size, test)) continue;
      b[axis] -= Math.sign(d);
      return Math.sign(d);
    }
    return 0;
  };
  let hits = 0,
    runs = 0;
  while (runs < 3000) {
    const size = 1 + int(9);
    const cells = Array.from({ length: 144 }, () => int(5) === 0);
    const test = (tx, ty) => tx < 0 || ty < 0 || tx > 11 || ty > 11 || cells[ty * 12 + tx];
    const b = box(int(12 * size), int(12 * size), 1 + int(2 * size), 1 + int(2 * size));
    if (boxTouchesTile(b, size, test)) continue;
    const dx = int(8 * size) - 4 * size,
      dy = int(8 * size) - 4 * size;
    const slow = { ...b };
    const want = { x: walk(slow, 'x', dx, size, test), y: walk(slow, 'y', dy, size, test) };
    const got = moveBox(b, dx, dy, size, test);
    assert.deepStrictEqual([got, b], [want, slow], `run ${runs}`);
    if (got.x || got.y) hits++;
    runs++;
  }
  ok(hits > 500 && hits < 2900, `a mix of hits and free moves (${hits})`);
}

// A GridMap answers the same question.
{
  const grid = GridMap.fromRows(ROWS, { '.': 0, '#': 1 }, 3);
  const b = box(8, 8, 6, 8);
  moveBox(b, 100, 0, 1 << grid.cellShift, (tx, ty) => grid.cellAt(tx, ty) !== 0);
  eq(b.x, 18);
}

// ---- regions and pans ----
{
  const rooms = [box(0, 0, 100, 80), box(100, 0, 200, 80)];
  eq([regionAt(rooms, 99, 0), regionAt(rooms, 100, 79), regionAt(rooms, 100, 80)], [0, 1, -1]);
  const cam = camera2d(100, 80);
  eq(panCamera(cam, rooms[0], 30), true, 'already inside');
  const xs = [];
  while (!panCamera(cam, rooms[1], 30)) xs.push(cam.x);
  eq([xs, cam.x, cam.y], [[30, 60, 90], 100, 0]);
  const back = camera2d(100, 80, 150, 5);
  while (!panCamera(back, rooms[0], 7));
  eq(back, clampCamera(camera2d(100, 80, 150, 5), rooms[0]), 'a pan ends where the clamp does');
  throws(() => panCamera(cam, rooms[0], 0), /pan step/);
}

// ---- shake ----
{
  const s = cameraShake();
  eq(shakeOffset(s), { x: 0, y: 0 });
  stepShake(s);
  eq(s, { power: 0, frames: 0, left: 0 });
  startShake(s, 4, 8);
  const seen = [];
  for (let i = 0; i < 9; i++) {
    const o = shakeOffset(s);
    ok(!Object.is(o.x, -0) && !Object.is(o.y, -0), 'no -0');
    seen.push(Math.max(Math.abs(o.x), Math.abs(o.y)));
    stateHash(s); // plain data
    stepShake(s);
  }
  eq(seen, [4, 4, 3, 3, 2, 2, 1, 1, 0], 'fades to nothing');
  startShake(s, 6, 10);
  startShake(s, 2, 50);
  eq(s, { power: 6, frames: 10, left: 10 }, 'a weaker shake does not replace a stronger one');
  for (let i = 0; i < 8; i++) stepShake(s);
  startShake(s, 2, 50);
  eq(s, { power: 2, frames: 50, left: 50 }, 'until that one has faded');
  throws(() => startShake(s, 0, 5), /shake power/);
  throws(() => startShake(s, 1, 0), /shake frames/);
}

console.log(`PASS world2d (${checks} checks)`);
