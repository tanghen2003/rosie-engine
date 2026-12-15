// core/world2d: box overlap, moving a box through solid tiles and ledges (against a
// one-unit-at-a-time reference), falling bodies, camera regions, pans and shake. GridMap is also tested in poly.test.mjs and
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
  moveBody,
  bodyBox,
  dropThrough,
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
  // A ledge holds the box only as its lowest row enters the ledge's top row.
  const onLedge = (b, size, ledge) => {
    const feet = b.y + b.h - 1;
    return feet % size === 0 && boxTouchesTile({ ...b, y: feet, h: 1 }, size, ledge);
  };
  const walk = (b, axis, d, size, test, ledge) => {
    for (let i = 0; i < Math.abs(d); i++) {
      b[axis] += Math.sign(d);
      const lands = axis === 'y' && d > 0 && onLedge(b, size, ledge);
      if (!lands && !boxTouchesTile(b, size, test)) continue;
      b[axis] -= Math.sign(d);
      return Math.sign(d);
    }
    return 0;
  };
  let hits = 0,
    runs = 0;
  while (runs < 3000) {
    const size = 1 + int(9);
    const cells = Array.from({ length: 144 }, () => int(10)); // 0, 1 solid; 2 a ledge
    const test = (tx, ty) => tx < 0 || ty < 0 || tx > 11 || ty > 11 || cells[ty * 12 + tx] < 2;
    const ledge = (tx, ty) => cells[ty * 12 + tx] === 2;
    const b = box(int(12 * size), int(12 * size), 1 + int(2 * size), 1 + int(2 * size));
    if (boxTouchesTile(b, size, test)) continue;
    const dx = int(8 * size) - 4 * size,
      dy = int(8 * size) - 4 * size;
    const slow = { ...b };
    const want = {
      x: walk(slow, 'x', dx, size, test, ledge),
      y: walk(slow, 'y', dy, size, test, ledge),
    };
    const got = moveBox(b, dx, dy, size, test, ledge);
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

// ---- falling bodies ----
{
  // Row 2 holds a ledge, row 5 is the floor; a wall stands at column 7.
  const MAP = ['.......#', '.......#', '..===..#', '.......#', '.......#', '########'];
  const at = (c) => (tx, ty) => MAP[ty]?.[tx] === c;
  const rules = { w: 8, h: 8, tile: 8, gravity: 6, maxFall: 72, solid: at('#'), ledge: at('=') };
  const body = (x, y) => ({ x: x * 16, y: y * 16, vx: 0, vy: 0, onGround: false });
  const run = (b, n, r = rules) => Array.from({ length: n }, () => moveBody(b, r));
  const landings = (hits) => hits.filter((h) => h.landed).length;

  const b = body(20, 0);
  eq(moveBody(b, rules), { x: 0, y: 0, landed: false });
  eq([b.vy, b.y], [6, 6], 'gravity first, then the move');
  eq(landings(run(b, 60)), 1, 'lands once and stays');
  eq([b.onGround, bodyBox(b, rules)], [true, box(20, 8, 8, 8)], 'on the ledge');

  b.vy = -90; // a jump
  eq([moveBody(b, rules).landed, b.onGround], [false, false]);
  eq(landings(run(b, 60)), 1);

  b.vx = 24; // walks off the ledge, falls to the floor, stops at the wall
  const off = run(b, 120);
  eq([landings(off), off.filter((h) => h.x).length], [1, 1]);
  eq([bodyBox(b, rules), b.vx, b.onGround], [box(48, 32, 8, 8), 0, true]);
  eq(dropThrough(b, rules), false, 'the floor is solid');

  const up = body(20, 32); // from the floor up through the ledge, then down onto it
  run(up, 2);
  up.vy = -110;
  const heads = run(up, 80);
  eq([heads.some((h) => h.y < 0), bodyBox(up, rules).y], [false, 8]);
  eq(dropThrough(up, rules), true);
  eq([up.onGround, dropThrough(up, rules)], [false, false], 'not from the air');
  eq(landings(run(up, 60)), 1);
  eq(bodyBox(up, rules).y, 32, 'down to the floor');

  // Half on the ledge and half on a block: the block holds it.
  const half = { ...rules, solid: (tx, ty) => (tx === 5 && ty === 2) || rules.solid(tx, ty) };
  const edge = body(36, 0);
  run(edge, 40, half);
  eq([edge.onGround, dropThrough(edge, half)], [true, false]);
  eq(dropThrough(edge, { ...half, ledge: undefined }), false, 'no ledges in the rules');

  // A ceiling stops the rise; the fall is never faster than maxFall, nor through a floor.
  const low = { ...rules, solid: (tx, ty) => ty < 0 || rules.solid(tx, ty) };
  const c = body(0, 4);
  c.vy = -200;
  eq([moveBody(c, low).y, c.vy, c.y], [-1, 0, 0]);
  const fast = { ...rules, subBits: 0, gravity: 500, maxFall: 400 };
  const d = { x: 0, y: -1000, vx: 0, vy: 0, onGround: false };
  moveBody(d, fast);
  eq([d.vy, d.y], [400, -600]);
  run(d, 3, fast);
  eq([d.y, d.vy, d.onGround], [32, 0, true]);

  throws(() => moveBody({ ...b, x: 0.5 }, rules), /body x/);
  throws(() => moveBody({ ...b, vx: 0.5 }, rules), /body vx/);
  throws(() => moveBody(b, { ...rules, gravity: -1 }), /gravity/);
  throws(() => moveBody(b, { ...rules, subBits: 9 }), /subBits/);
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
