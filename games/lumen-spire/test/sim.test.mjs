// Unit tests for the sim layer: player, camera, objects, tower, step rules.
import assert from 'node:assert/strict';
import { NES_BUTTON } from '@rosie-engine/nes';
import { createState, PX } from '../dist/sim/state.js';
import {
  createTower,
  buildPlatformRow,
  anchorColumn,
  mainLedgeWidth,
  PLATFORM_GAP,
} from '../dist/sim/tower.js';
import { movePlayer, X_MIN, X_MAX } from '../dist/sim/player.js';
import { moveCamera, swallowed, riseSpeed, DARK_DEPTH } from '../dist/sim/camera.js';
import { behaviors, updateObjects } from '../dist/sim/objects.js';
import { step } from '../dist/sim/step.js';
import { PLAYER, CAMERA, SCORE, OBJECTS } from '../dist/content/tuning.js';

const { A, Left, Right, Start } = NES_BUTTON;
const T = { Title: 0, Play: 1, Fallen: 2 };
const K = { Ember: 1, Wisp: 2, Spark: 3 };
let checks = 0;
const ok = (c, m) => (assert.ok(c, m), checks++);
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const tower = createTower();
const play = (seed = 9) => {
  const s = createState(seed);
  s.phase = T.Play;
  return s;
};
// `pressed`: the jump button (A) went down this frame.
const move = (s, held = 0, pressed = false) => {
  const ev = [];
  movePlayer(tower, s, { held, edges: pressed ? [{ button: A, down: true }] : [] }, ev);
  return ev;
};

// ---- player ----
{
  const s = play();
  eq(move(s, A, true), [{ type: 'jump' }], 'jump from the floor');
  eq(s.player.vy, -PLAYER.jumpSpeed + PLAYER.gravity);
  move(s, 0); // released: upward speed capped
  ok(s.player.vy >= -PLAYER.jumpCut, 'releasing jump cuts the rise');
}
{
  // Jump buffer: pressed while airborne a few frames before landing still jumps on landing.
  const s = play();
  s.player.onGround = false;
  s.player.y = PX(-3); // lands within the buffer window
  s.player.vy = 0;
  move(s, A, true); // pressed mid-air
  let jumped = false;
  for (let i = 0; i < PLAYER.jumpBufferFrames && !jumped; i++)
    jumped = move(s, A).length > 0 || (s.player.onGround === false && s.player.vy < 0);
  ok(jumped, 'buffered jump fires on landing');
}
{
  // Coyote time: walking off a ledge, a late jump still works; too late does not.
  const at = (late) => {
    const s = play(3);
    const row = tower.platformRow(s.levelSeed, 1);
    const right = row.lastIndexOf(3); // right end of some ledge
    s.player.y = PX(-PLATFORM_GAP);
    s.player.x = PX((right + 1) * 8); // just past the right end: no ledge under either foot
    for (let i = 0; i < late; i++) move(s, 0);
    return move(s, A, true).length > 0;
  };
  ok(at(0) && at(PLAYER.coyoteFrames - 2), 'jump allowed shortly after leaving a ledge');
  ok(!at(PLAYER.coyoteFrames + 2), 'not after coyote time');
}
{
  // One-way ledges: rising passes through, falling lands exactly on the top.
  const s = play(5);
  const row = tower.platformRow(s.levelSeed, 1);
  const col = row.findIndex((t) => t === 2);
  s.player.x = PX(col * 8);
  s.player.y = PX(-PLATFORM_GAP + 10); // just below the ledge top
  s.player.onGround = false;
  s.player.vy = -900;
  move(s, A);
  ok(s.player.y < PX(-PLATFORM_GAP + 10) && !s.player.onGround, 'passes up through a ledge');
  for (let i = 0; i < 60 && !s.player.onGround; i++) move(s, A);
  eq(s.player.y, PX(-PLATFORM_GAP), 'lands on the ledge top');
}
{
  const s = play();
  for (let i = 0; i < 300; i++) move(s, Left);
  eq(s.player.x, X_MIN, 'left wall');
  for (let i = 0; i < 300; i++) move(s, Right);
  eq(s.player.x, X_MAX, 'right wall');
  ok(!s.player.facingLeft);
  ok(s.player.walk > 0, 'walk counter runs on the ground');
}

// ---- camera ----
{
  const s = play();
  const y0 = s.camY;
  moveCamera(s);
  eq(s.camY, y0, 'no rise before the climb starts');
  s.height = CAMERA.scrollFromHeight;
  moveCamera(s);
  eq(s.camY, y0 - CAMERA.baseSpeed, 'rises once the climb starts');
  s.height = 100000;
  eq(riseSpeed(s), CAMERA.maxSpeed, 'speed is capped');
  s.player.y = s.camY - PX(200); // far above: camera eases toward it
  const before = s.camY;
  moveCamera(s);
  ok(before - s.camY > CAMERA.maxSpeed, 'follows a climber above the view');
  s.player.y = s.camY + PX(DARK_DEPTH + 9);
  ok(swallowed(s), 'swallowed by the darkness');
  s.scrolling = false;
  ok(!swallowed(s), 'before scrolling, the darkness is not there');
}

// ---- objects ----
const ctxFor = (s) => {
  const events = [];
  return { s, events, prevFeet: s.player.y, fall: () => events.push({ type: 'fall' }) };
};
{
  const s = play();
  s.objects.clear();
  const p = s.player;
  const e = s.objects.spawn(0, 31, { kind: K.Ember, x: p.x, y: p.y - PX(12) });
  const ctx = ctxFor(s);
  updateObjects(ctx);
  eq(
    [ctx.events[0].type, s.bonus, s.objects.isActive(e)],
    ['ember', SCORE.ember, false],
    'ember collected',
  );
  const kinds = [];
  s.objects.forEachActive(0, 31, (i) => void kinds.push(s.objects.fields.kind[i]));
  eq(kinds, [K.Spark], 'a spark remains');
  for (let i = 0; i < OBJECTS.sparkFrames; i++) updateObjects(ctxFor(s));
  eq(s.objects.count, 0, 'spark expires');
}
{
  // Stomp: falling onto a wisp from above.
  const s = play();
  s.objects.clear();
  const p = s.player;
  p.vy = 300;
  const w = s.objects.spawn(0, 31, {
    kind: K.Wisp,
    x: p.x,
    y: p.y - PX(2),
    base: p.y - PX(2),
    vx: 0,
    t: 0,
  });
  const ctx = ctxFor(s);
  ctx.prevFeet = p.y - PX(3);
  updateObjects(ctx);
  eq(
    [ctx.events[0].type, p.vy, s.bonus, s.objects.isActive(w)],
    ['stomp', -PLAYER.stompBounce, SCORE.stomp, false],
  );
}
{
  // Side contact ends the run.
  const s = play();
  s.objects.clear();
  const p = s.player;
  p.vy = 0;
  s.objects.spawn(0, 31, {
    kind: K.Wisp,
    x: p.x + PX(3),
    y: p.y - PX(10),
    base: p.y - PX(10),
    vx: 0,
    t: 0,
  });
  const ctx = ctxFor(s);
  updateObjects(ctx);
  eq(
    ctx.events.map((e) => e.type),
    ['fall'],
    'touching a wisp from the side',
  );
}
{
  // Wisps bounce off the walls and bob.
  const s = play();
  s.objects.clear();
  const w = s.objects.spawn(0, 31, {
    kind: K.Wisp,
    x: X_MAX - 10,
    y: PX(-100),
    base: PX(-100),
    vx: 200,
    t: 0,
  });
  behaviors[K.Wisp].tick(ctxFor(s), w);
  eq([s.objects.fields.x[w], s.objects.fields.vx[w]], [X_MAX, -200], 'bounces at the wall');
  // And objects far below the view are dropped.
  const low = s.objects.spawn(0, 31, { kind: K.Ember, x: 0, y: s.camY + PX(400) });
  updateObjects(ctxFor(s));
  ok(!s.objects.isActive(low), 'despawned below the view');
  eq(Object.keys(behaviors).map(Number).sort(), [1, 2, 3], 'every kind has a behaviour');
}

// ---- tower ----
for (let seed = 1; seed <= 40; seed++)
  for (let p = 1; p <= 400; p++) {
    const cols = [...buildPlatformRow(seed, p)].flatMap((t, c) => (t ? [c] : []));
    if (
      cols.length < mainLedgeWidth(p) ||
      Math.abs(anchorColumn(seed, p) - anchorColumn(seed, p - 1)) > 5
    )
      assert.fail(`unreachable: seed ${seed} row ${p}`);
    if (cols.some((c) => c < 2 || c > 29)) assert.fail(`ledge in wall: seed ${seed} row ${p}`);
  }
checks++;
eq([...buildPlatformRow(1, 0)].filter(Boolean).length, 28, 'the floor spans the tower');
{
  const a = createTower(2),
    b = createTower();
  for (let p = 0; p < 50; p++) eq(a.platformRow(77, p), b.platformRow(77, p));
  ok(PLATFORM_GAP < 47, 'ledges are closer than the jump height');
}

// ---- step rules ----
{
  const s = createState(4);
  eq(step(tower, s, { held: 0 }), [], 'title waits');
  eq(
    step(tower, s, {
      held: 0,
      edges: [
        { button: Start, down: true },
        { button: Start, down: false },
      ],
    }),
    [{ type: 'start', run: 1 }],
  );
  eq(s.phase, T.Play);
  s.player.y = s.camY + PX(400); // drop into the void
  const ev = step(tower, s, { held: 0 });
  eq([ev.map((e) => e.type), s.phase, s.best], [['fall'], T.Fallen, 0]);
  eq(
    step(tower, s, { held: A, edges: [{ button: A, down: true }] }),
    [],
    'no restart during the fall',
  );
  while (s.timer) step(tower, s, { held: 0 });
  eq(
    step(tower, s, { held: A, edges: [{ button: A, down: true }] }),
    [{ type: 'start', run: 2 }],
    'restart',
  );
  eq([s.run, s.phase, s.height, s.bonus], [2, T.Play, 0, 0], 'a fresh run');
}

console.log(`PASS sim (${checks} checks)`);
