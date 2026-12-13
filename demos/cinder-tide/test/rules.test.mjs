// Cinder Tide's rules, one at a time on hand-made states: shots and damage, scores and
// item drops, power levels and the volley they fire, items and their caps, the bomb,
// losing a glider and the continue countdown, the bosses' entry, hull and arms, the
// laser, and the stage clear bonus.
import assert from 'node:assert/strict';
import { initState, newRun } from '../src/sim/state.mjs';
import { step } from '../src/sim/step.mjs';
import { PAD } from '../src/sim/pad.mjs';
import { startBoss, ENTER, laserStage } from '../src/sim/bosses.mjs';
import { VOLLEYS } from '../src/sim/player.mjs';
import {
  BOMB,
  CLEAR_BONUS,
  FOES,
  LEVEL_MAX,
  PLAYER,
  RUN,
  SPINDLE,
  SUB,
  WARDEN,
  WARDEN_LASER,
} from '../src/content/tuning.mjs';

const IDLE = { held: 0, edges: [] };
const press = (name) => ({ held: PAD.bit(name), edges: [{ button: PAD.bit(name), down: true }] });
const FIRE = { held: PAD.bit('Fire'), edges: [] };
const types = (events) => events.map((e) => e.type);
let checks = 0;

// A run in play with the script far away (no waves), the glider safe unless asked.
function scene({ safe = true } = {}) {
  const s = initState(7);
  newRun(s);
  s.t = 100000;
  s.next = 1e9;
  if (!safe) s.player.inv = 0;
  return s;
}
const foe = (s, kind, x, y, extra = {}) => {
  const f = {
    kind,
    path: 'line',
    x: x * SUB,
    y: y * SUB,
    y0: y * SUB,
    hp: FOES[kind].hp,
    age: 100,
    item: '',
    flash: 0,
    ...extra,
  };
  s.foes.push(f);
  return f;
};

// Title: Start begins a run.
{
  const s = initState(1);
  assert.equal(s.phase, 'title');
  assert.deepEqual(types(step(s, press('Start'))), ['start']);
  assert.equal(s.phase, 'play');
  assert.equal(s.lives, PLAYER.lives);
  checks += 3;
}

// Shots: each volley per level, damage, kill score and blast.
{
  const s = scene();
  step(s, FIRE);
  assert.equal(s.shots.length, VOLLEYS[1].length, 'level 1 fires two shots');
  for (let level = 2; level <= LEVEL_MAX; level++) {
    const t = scene();
    t.level = level;
    step(t, FIRE);
    assert.equal(t.shots.length, VOLLEYS[level].length, `level ${level} volley`);
  }
  const d = foe(s, 'dart', 120, s.player.y >> 4);
  for (let k = 0; k < 20 && s.foes.length; k++) step(s, FIRE);
  assert.equal(s.foes.length, 0, 'the dart is shot down');
  assert.equal(s.score, FOES.dart.score);
  assert.ok(s.blasts.length > 0, 'it leaves a blast');
  assert.ok(d.hp <= 0);
  checks += 4 + LEVEL_MAX - 1;
}

// Damage counts down: a moth takes several shots, flashing when hit.
{
  const s = scene();
  const m = foe(s, 'moth', 110, s.player.y >> 4);
  s.shots.push({ x: m.x, y: m.y, vx: 0, vy: 0 });
  step(s, IDLE);
  assert.equal(m.hp, FOES.moth.hp - 1);
  assert.ok(m.flash > 0);
  checks += 2;
}

// Items: a carrier drops its item; P raises the level up to the top, then scores;
// B adds a bomb up to the cap.
{
  const s = scene();
  const k = foe(s, 'kite', 200, 100, { hp: 1, item: 'P' });
  s.shots.push({ x: k.x, y: k.y, vx: 0, vy: 0 });
  step(s, IDLE);
  assert.equal(s.items.length, 1, 'the kite drops a P');
  assert.equal(s.items[0].kind, 'P');
  const grab = (kind) => {
    s.items = [{ x: s.player.x, y: s.player.y, kind, age: 0 }];
    return types(step(s, IDLE));
  };
  for (let l = 2; l <= LEVEL_MAX; l++) {
    assert.ok(grab('P').includes('item'));
    assert.equal(s.level, l);
  }
  const before = s.score;
  grab('P');
  assert.equal(s.level, LEVEL_MAX, 'the level stops at the top');
  assert.equal(s.score, before + 1000, 'and a spare P scores');
  s.bombs = BOMB.max - 1;
  grab('B');
  grab('B');
  assert.equal(s.bombs, BOMB.max, 'bombs stop at the cap');
  checks += 6 + 2 * (LEVEL_MAX - 1);
}

// The bomb: clears bullets for points, hurts every foe, costs a bomb and keeps the
// glider safe.
{
  const s = scene({ safe: false });
  for (let i = 0; i < 5; i++)
    s.bullets.push({ x: 200 * SUB, y: (40 + i * 20) * SUB, vx: 0, vy: 0, c: 0 });
  foe(s, 'barge', 250, 200);
  const bombs = s.bombs;
  const ev = types(step(s, press('Bomb')));
  assert.ok(ev.includes('bomb'));
  assert.equal(s.bullets.length, 0);
  assert.equal(s.bombs, bombs - 1);
  assert.ok(s.player.inv >= BOMB.frames, 'safe during the bomb');
  assert.equal(
    s.score,
    5 * BOMB.bulletScore + (BOMB.damage >= FOES.barge.hp ? FOES.barge.score : 0),
  );
  assert.ok(
    !types(step(s, press('Bomb'))).includes('bomb'),
    'no second bomb while one is going off',
  );
  s.bombs = 0;
  s.bombT = 0;
  assert.ok(!types(step(s, press('Bomb'))).includes('bomb'), 'none with an empty stock');
  checks += 7;
}

// Losing a glider: a bullet on its core; the level drops, it comes back safe; with the
// last one the continue countdown starts, Start carries on, waiting it out is game over.
{
  const s = scene({ safe: false });
  s.level = 3;
  s.bullets.push({ x: s.player.x, y: s.player.y, vx: 0, vy: 0, c: 0 });
  assert.ok(types(step(s, IDLE)).includes('hit'));
  assert.equal(s.lives, PLAYER.lives - 1);
  assert.equal(s.level, 2);
  for (let k = 0; k < PLAYER.respawn; k++) step(s, IDLE);
  assert.equal(s.player.dead, 0);
  assert.ok(s.player.inv > 0, 'back with a moment of safety');
  s.bullets.push({ x: s.player.x, y: s.player.y, vx: 0, vy: 0, c: 0 });
  assert.ok(!types(step(s, IDLE)).includes('hit'), 'safe means safe');
  checks += 6;

  const c = scene({ safe: false });
  c.lives = 1;
  c.bullets.push({ x: c.player.x, y: c.player.y, vx: 0, vy: 0, c: 0 });
  step(c, IDLE);
  assert.equal(c.phase, 'continue');
  const again = structuredClone(c);
  assert.ok(types(step(again, press('Start'))).includes('continue'));
  assert.equal(again.phase, 'play');
  assert.equal(again.lives, PLAYER.lives);
  assert.equal(again.continues, 1);
  let over = false;
  for (let k = 0; k <= RUN.continueFrames && !over; k++)
    over = types(step(c, IDLE)).includes('over');
  assert.ok(over, 'the countdown ends the game');
  assert.equal(c.phase, 'over');
  for (let k = 0; k <= RUN.overFrames; k++) step(c, IDLE);
  assert.equal(c.phase, 'title', 'and goes back to the title');
  checks += 8;
}

// Bodies hurt too: flying into a foe.
{
  const s = scene({ safe: false });
  foe(s, 'kite', s.player.x >> 4, s.player.y >> 4);
  assert.ok(types(step(s, IDLE)).includes('hit'));
  checks++;
}

// The Spindle: cannot be hurt while it rolls in; beaten, it scores and drops P and B.
{
  const s = scene();
  startBoss(s, 'spindle');
  const b = s.boss;
  s.shots.push({ x: b.x, y: b.y, vx: 0, vy: 0 });
  step(s, IDLE);
  assert.equal(b.hp, SPINDLE.hp, 'no damage while entering');
  for (let k = 0; k < ENTER.spindle; k++) step(s, IDLE);
  b.hp = 1;
  s.shots.push({ x: b.x, y: b.y, vx: 0, vy: 0 });
  step(s, IDLE);
  assert.ok(b.dying > 0, 'beaten');
  assert.equal(s.score, SPINDLE.score);
  assert.deepEqual(s.items.map((i) => i.kind).sort(), ['B', 'P']);
  for (let k = 0; k < 100 && s.boss; k++) step(s, IDLE);
  assert.equal(s.boss, null, 'and goes');
  checks += 5;
}

// The Tidewarden: arms catch the shots in front of them and score when shot off; the
// laser charges before it fires and hits along its line; beating it clears the stage
// with the bonus.
{
  const s = scene({ safe: false });
  s.player.inv = 1e6;
  startBoss(s, 'warden');
  for (let k = 0; k < ENTER.warden + 1; k++) step(s, IDLE);
  const b = s.boss;
  const arm = b.arms[0];
  const [ax, ay] = [b.x - 6 * SUB, b.y - 46 * SUB];
  arm.hp = 1;
  s.shots.push({ x: ax, y: ay, vx: 0, vy: 0 });
  step(s, IDLE);
  assert.ok(arm.hp <= 0, 'the arm is shot off');
  assert.equal(s.score, WARDEN.armScore);
  assert.equal(b.hp, WARDEN.hp, 'the hull is untouched');

  b.hp = Math.trunc(WARDEN.hp / 2); // phase 2: the laser
  let stages = new Set();
  for (let k = 0; k < WARDEN_LASER.every; k++) {
    step(s, IDLE);
    stages.add(laserStage(b));
    if (laserStage(b) === 2) break;
  }
  assert.ok(stages.has(1) && stages.has(2), 'it charges, then fires');
  s.player.inv = 0;
  s.bullets = [];
  [s.player.x, s.player.y] = [60 * SUB, b.ly];
  assert.ok(types(step(s, IDLE)).includes('hit'), 'the beam hits on its line');

  const t = scene();
  startBoss(t, 'warden');
  for (let k = 0; k < ENTER.warden + 1; k++) step(t, IDLE);
  t.player.inv = 1e6;
  t.boss.hp = 1;
  t.shots.push({ x: t.boss.x, y: t.boss.y, vx: 0, vy: 0 });
  step(t, IDLE);
  const score = t.score;
  let clear = null;
  for (let k = 0; k < RUN.dyingFrames + 5 && !clear; k++)
    clear = step(t, IDLE).find((e) => e.type === 'clear');
  assert.ok(clear, 'beating it clears the stage');
  assert.equal(t.phase, 'clear');
  assert.equal(clear.bonus, t.lives * CLEAR_BONUS.life + t.bombs * CLEAR_BONUS.bomb);
  assert.equal(t.score, score + clear.bonus);
  checks += 8;
}

console.log(`PASS cinder-tide rules: ${checks} checks`);
