// The rules on their own: start, running and jumping, the view, fireflies' movement and
// spawning, the parts of the night and swarms, moths, catching, settings commands and the
// end of the night.
import assert from 'node:assert/strict';
import { NES_BUTTON } from '@rosie-engine/nes';
import { createState, snapshotState } from '../dist/sim/state.js';
import { step } from '../dist/sim/step.js';
import { nightPart, isDawn } from '../dist/sim/night.js';
import { catchBox } from '../dist/sim/player.js';
import { workload } from '../dist/sim/cpu.js';
import {
  BURST,
  CPU,
  FLIES,
  MOTHS,
  NIGHT,
  PLAYER,
  ROUND,
  SCREEN,
  SUB,
  SUNRISE,
  WORLD,
} from '../dist/content/tuning.js';

const { A, Right, Start } = NES_BUTTON;
let checks = 0;
const ok = (c, m) => (assert.ok(c, m), checks++);
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const press = (button) => ({ held: button, edges: [{ button, down: true }] });
const idle = { held: 0 };
const started = (seed = 1) => {
  const s = createState(seed);
  const ev = step(s, press(Start));
  eq(
    ev.map((e) => e.type),
    ['start'],
    'Start begins the night',
  );
  return s;
};

// 1. Title: fireflies drift, nothing else happens until Start.
{
  const s = createState(5);
  for (let i = 0; i < 300; i++) eq(step(s, idle).length, 0);
  eq(s.phase, 0, 'still on the title');
  ok(s.flies.count > 0, 'fireflies come out on the title screen');
  started(5);
}

// 2. Running and jumping stay on the ground and inside the garden; the view follows.
{
  const s = started();
  eq(s.camX, PLAYER.startX + PLAYER.size / 2 - SCREEN.width / 2, 'the view starts centred');
  for (let i = 0; i < 400; i++) step(s, { held: Right });
  eq(s.player.x, PLAYER.maxX * SUB, 'running stops at the right edge');
  eq(s.camX, WORLD.width - SCREEN.width, 'the view stops at the garden edge');
  const ev = step(s, press(A));
  ok(ev.some((e) => e.type === 'jump') && s.player.vy < 0, 'A jumps');
  let top = s.player.y;
  for (let i = 0; i < 120; i++) {
    step(s, { held: A });
    top = Math.min(top, s.player.y);
  }
  ok(s.player.onGround && s.player.y === SCREEN.groundY * SUB, 'lands back on the ground');
  ok(SCREEN.groundY - top / SUB > 50, 'a held jump goes high');
}

// 3. The night: each part's cap holds, fireflies stay in the garden's sky and near the
//    view, swarms come, and the dawn swarm fills the table.
{
  const s = started(9);
  let swarms = 0,
    dawns = 0,
    dawnMax = 0;
  const parts = new Set();
  for (let t = 0; t < ROUND.frames - 1; t++) {
    const ev = step(s, idle);
    swarms += ev.filter((e) => e.type === 'swarm').length;
    dawns += ev.filter((e) => e.type === 'dawn').length;
    parts.add(nightPart(s));
    if (isDawn(s)) dawnMax = Math.max(dawnMax, s.flies.count);
    else ok(s.flies.count <= nightPart(s).cap, 'never more than the cap');
    if (t % 97) continue;
    const f = s.flies.fields;
    s.flies.forEachActive(0, FLIES.capacity - 1, (i) => {
      ok(f.x[i] >= FLIES.minX * SUB && f.x[i] <= FLIES.maxX * SUB, 'x stays in the garden');
      ok(f.y[i] >= 16 * SUB && f.y[i] < SCREEN.groundY * SUB, 'y stays in the sky');
      ok(Math.abs(f.x[i] / SUB - (s.camX + 128)) <= 161, 'fireflies stay near the view');
    });
  }
  eq(parts.size, NIGHT.length + 1, 'every part of the night comes');
  ok(swarms >= 6, `swarms gather (${swarms})`);
  eq(dawns, 1, 'one dawn');
  ok(dawnMax >= BURST.cap - 4, `the dawn swarm nearly fills the table (${dawnMax})`);
}

// 4. Catching: a firefly inside the jar's box is caught, scores and leaves a spark. A
//    settling firefly moves less than a pixel a frame, so it is still in the box.
{
  const s = started(3);
  s.flies.clear();
  s.spawnTimer = 1000; // no new fireflies during this check
  const [l, t] = catchBox(s);
  s.flies.spawn(0, 0, { x: (l + 2) * SUB, y: (t + 2) * SUB, vx: 0, lane: 0, settling: 1 });
  const ev = step(s, idle);
  ok(
    ev.some((e) => e.type === 'catch'),
    'catch event',
  );
  eq(s.caught, 1, 'caught counts');
  eq(s.flies.count, 0, 'the firefly is gone');
  eq(s.sparks.count, 1, 'a spark is left');
  s.flies.spawn(0, 0, { x: (l - 9) * SUB, y: (t + 2) * SUB, vx: 0, lane: 0, settling: 1 });
  ok(!step(s, idle).some((e) => e.type === 'catch'), 'a firefly beside the jar stays free');
}

// 5. A moth that reaches the child knocks fireflies out of the jar; then the child is safe
//    for a while. The lower moth lane bobs down into the child's body within one bob cycle.
{
  const s = started(6);
  s.caught = 10;
  s.flies.clear();
  s.spawnTimer = 1000;
  s.mothTimer = -100000; // no other moths
  const px = s.player.x / SUB;
  s.moths.spawn(0, 0, { x: (px + 2) * SUB, vx: 0, lane: 1, bob: 0, life: 200 });
  const hits = [];
  for (let i = 0; i < 80 && !hits.length; i++)
    hits.push(...step(s, idle).filter((e) => e.type === 'hit'));
  eq(hits, [{ type: 'hit', lost: MOTHS.knock }], 'the moth knocks fireflies out');
  eq(s.caught, 10 - MOTHS.knock, 'they leave the jar');
  eq(s.flies.count, MOTHS.knock, 'and fly off');
  ok(s.player.safe > 0, 'the child is safe for a while');
  for (let i = 0; i < 30; i++) ok(!step(s, idle).some((e) => e.type === 'hit'), 'no second hit');
}

// 6. Host commands change the hardware settings; other commands are ignored.
{
  const s = createState(2);
  eq(
    s.settings,
    { spriteLimit: true, flicker: 1, slowdown: true, vram: 0, lookUp: false },
    'defaults: hardware limit, alternate, slowdown, two nametables',
  );
  step(s, {
    held: 0,
    commands: [
      'limit-off',
      'flicker-rotate',
      'slowdown-off',
      'vram-horizontal',
      'vram-four',
      'something-else',
    ],
  });
  eq(
    s.settings,
    { spriteLimit: false, flicker: 2, slowdown: false, vram: 2, lookUp: false },
    'commands apply',
  );
  step(s, press(Start));
  eq(s.settings.flicker, 2, 'settings carry over into the night');
}

// 7. Slowdown: a quiet frame fits in one video frame. A crowded one does not: its video
//    frames are lag frames that change nothing but keep a press, and the logic frame runs
//    once its work is done. With slowdown off there are none.
{
  const crowd = (s) => {
    s.spawnTimer = 1000;
    s.mothTimer = -100000;
    s.flies.clear();
    for (let i = 0; i < 64; i++)
      s.flies.spawn(0, FLIES.capacity - 1, {
        x: (s.camX + 4 * i) * SUB,
        y: 60 * SUB,
        vx: 0,
        lane: 0,
      });
  };
  const s = started(8);
  s.spawnTimer = 1000;
  for (let i = 0; i < 30; i++) {
    step(s, idle);
    ok(!s.lag, 'a quiet night has no lag frames');
  }
  eq(s.lagFrames, 0);
  crowd(s);
  ok(workload(s) > CPU.frameCycles, `64 fireflies take more than a frame (${workload(s)})`);
  const before = JSON.stringify(snapshotState(s));
  const tick = s.tick;
  const ev = step(s, press(A)); // the work does not fit: a lag frame
  ok(s.lag && ev.length === 0, 'a lag frame, no events');
  eq(s.tick, tick, 'no logic frame ran');
  eq(s.lagFrames, 1);
  const after = snapshotState(s);
  eq(
    { ...JSON.parse(before), frame: 0, lag: 0, lagFrames: 0, cpu: 0, cycles: 0, pendingPress: 0 },
    {
      ...JSON.parse(JSON.stringify(after)),
      frame: 0,
      lag: 0,
      lagFrames: 0,
      cpu: 0,
      cycles: 0,
      pendingPress: 0,
    },
    'nothing else changed',
  );
  eq(s.pendingPress, A, 'the press is kept');
  let jumped = false;
  for (let i = 0; i < 4 && !jumped; i++) jumped = step(s, idle).some((e) => e.type === 'jump');
  ok(jumped, 'the kept press jumps on the next logic frame');
  eq(s.pendingPress, 0);

  const off = started(8);
  step(off, { held: 0, commands: ['slowdown-off'] });
  crowd(off);
  for (let i = 0; i < 60; i++) ok((step(off, idle), !off.lag), 'slowdown off: no lag frames');
  eq(off.lagFrames, 0);
}

// 8. The night ends after ROUND.frames; the best score is kept; Start begins round 2.
{
  const s = started(4);
  step(s, { held: 0, commands: ['slowdown-off'] }); // count logic frames only
  s.caught = 7;
  let ended = 0;
  for (let i = 0; i < ROUND.frames - 1; i++) {
    s.moths.clear(); // standing still, the child would be hit
    if (step(s, idle).some((e) => e.type === 'end')) ended++;
  }
  eq(ended, 1, 'one end event');
  eq(s.phase, 2, 'result screen');
  eq(s.best, 7, 'best kept');
  eq(step(s, press(Start)).length, 0, 'the result screen waits before a restart');
  for (let i = 0; i < ROUND.resultWait; i++) step(s, idle);
  eq(step(s, press(Start)), [{ type: 'start', round: 2 }], 'another night');
  eq([s.caught, s.best, s.timer], [0, 7, ROUND.frames], 'fresh round, best kept');
}

// 9. The view pans up into the morning after a night, and comes back down when the next
//    night starts, while the child can already play.
{
  const s = started(5);
  step(s, { held: 0, commands: ['slowdown-off'] });
  s.moths.clear();
  s.timer = 1;
  step(s, idle);
  eq([s.phase, s.camY], [2, -SUNRISE.up], 'the result screen starts the pan');
  for (let i = 0; i < 200; i++) step(s, idle);
  eq(s.camY, -SUNRISE.height, 'the view rests in the morning sky');
  step(s, press(Start));
  eq([s.phase, s.camY], [1, -SUNRISE.height + SUNRISE.down], 'the next night pans back down');
  for (let i = 0; i < 100; i++) step(s, { held: Right });
  eq(s.camY, 0, 'on the garden again');
  ok(s.player.x > PLAYER.startX * SUB, 'the child ran during the pan');
}

// 10. The look-up switch pans the same way at any time, and back when it is turned off.
{
  const s = createState(6);
  step(s, { held: 0, commands: ['look-up'] });
  eq(s.camY, -SUNRISE.up, 'looking up starts the pan on the title screen');
  for (let i = 0; i < 300; i++) step(s, idle);
  eq(s.camY, -SUNRISE.height, 'and stops in the morning sky');
  step(s, { held: 0, commands: ['look-down'] });
  for (let i = 0; i < 300; i++) step(s, idle);
  eq(s.camY, 0, 'turning it off brings the view back');
}

console.log(`PASS sim (${checks} checks)`);
