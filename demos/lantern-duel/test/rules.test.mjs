// Lantern Duel's fighting rules, one at a time on hand-placed states: damage and stun,
// blocking (high, low and mid), crouching under a punch, KO and the next round, the match
// result, time up, the special's motion and its shot, chip damage, the pushbox and a slide
// stopped by the wall.
import assert from 'node:assert/strict';
import { MOVES } from '../src/content/moves.mjs';
import { ARENA, BODY, MATCH, SHOT, SUB } from '../src/content/tuning.mjs';
import { attacks } from '../src/sim/combat.mjs';
import { setMove } from '../src/sim/fighter.mjs';
import { PAD } from '../src/sim/pad.mjs';
import { initState, newMatch } from '../src/sim/state.mjs';
import { step } from '../src/sim/step.mjs';

let checks = 0;
const IDLE = { held: 0 };

// A round in play with the CPU standing still, fighter 0 at x0 and fighter 1 at x1 (world).
function fight(x0 = -20, x1 = 20) {
  const s = initState(7);
  newMatch(s);
  [s.phase, s.timer] = ['fight', 0];
  s.ai = { plan: 'wait', timer: 1e9, alert: false };
  [s.fighters[0].x, s.fighters[1].x] = [x0 * SUB, x1 * SUB];
  return s;
}
// Fighter i's attack, at its first active frame.
function attack(s, i, move) {
  const f = s.fighters[i];
  setMove(f, move);
  f.mframe = MOVES[move].startup;
}
// A frame input holding buttons, with presses for the ones newly down.
const press = (held, prev = 0) => {
  const edges = [];
  for (let b = 1; b <= 64; b <<= 1) if (held & ~prev & b) edges.push({ button: b, down: true });
  return { held, edges };
};
const B = (...names) => names.reduce((m, n) => m | PAD.bit(n), 0);

// A punch lands: damage, hit stun, the freeze, a slide away and a spark.
{
  const s = fight();
  attack(s, 0, 'punch');
  const events = [];
  attacks(s, events);
  const d = s.fighters[1];
  assert.deepEqual(events, [{ type: 'hit', who: 1, damage: MOVES.punch.damage }]);
  assert.equal(d.hp, MATCH.hp - MOVES.punch.damage);
  assert.equal(d.move, 'hit');
  assert.equal(d.stun, MOVES.punch.hitStun);
  assert.equal(s.freeze, MATCH.freezeHit);
  assert.ok(d.push > 0, 'pushed away from the attacker');
  assert.equal(s.sparks.length, 1);
  attacks(s, events);
  assert.equal(events.length, 1, 'an attack hits once');
  checks += 8;
}

// Holding back blocks a mid attack: block stun, no damage.
{
  const s = fight();
  s.fighters[1].back = true;
  attack(s, 0, 'kick');
  const events = [];
  attacks(s, events);
  assert.deepEqual(events, [{ type: 'block', who: 1 }]);
  assert.equal(s.fighters[1].hp, MATCH.hp);
  assert.equal(s.fighters[1].move, 'blockstun');
  assert.equal(s.fighters[1].stun, MOVES.kick.blockStun);
  checks += 4;
}

// High and low: a sweep beats a standing guard, not a low one; a jump kick the reverse.
{
  const guard = (crouch, move, y = 0) => {
    const s = fight();
    Object.assign(s.fighters[1], { back: true, crouch, move: crouch ? 'crouch' : 'idle' });
    attack(s, 0, move);
    s.fighters[0].y = y;
    const events = [];
    attacks(s, events);
    return events[0]?.type;
  };
  assert.equal(guard(false, 'sweep'), 'hit');
  assert.equal(guard(true, 'sweep'), 'block');
  assert.equal(guard(true, 'airKick', 40 * SUB), 'hit');
  assert.equal(guard(false, 'airKick', 40 * SUB), 'block');
  assert.equal(guard(true, 'punch'), undefined, 'a standing punch passes over a crouch');
  assert.equal(guard(true, 'lowPunch'), 'block');
  checks += 6;
}

// KO: the round ends, the loser falls, and after the end the next round starts fresh.
{
  const s = fight();
  s.fighters[1].hp = 3;
  attack(s, 0, 'punch');
  s.fighters[0].mframe--; // the next step's control() makes it active
  const events = step(s, IDLE);
  assert.ok(events.some((e) => e.type === 'ko' && e.winner === 0));
  assert.equal(s.phase, 'end');
  assert.equal(s.fighters[1].move, 'ko');
  let round = null;
  for (let k = 0; k < MATCH.endFrames && !round; k++)
    round = step(s, IDLE).find((e) => e.type === 'round');
  assert.equal(round?.round, 2);
  assert.deepEqual(
    s.fighters.map((f) => [f.wins, f.hp, f.move, f.x]),
    [
      [1, MATCH.hp, 'idle', -(ARENA.startGap >> 1) * SUB],
      [0, MATCH.hp, 'idle', (ARENA.startGap >> 1) * SUB],
    ],
  );
  assert.equal(s.phase, 'intro');
  checks += 6;
}

// The second round won takes the match; Start then goes back to the title.
{
  const s = fight();
  s.fighters[0].wins = 1;
  s.fighters[1].hp = 1;
  attack(s, 0, 'kick');
  s.fighters[0].mframe--;
  step(s, IDLE);
  let match = null;
  for (let k = 0; k < MATCH.endFrames && !match; k++)
    match = step(s, IDLE).find((e) => e.type === 'match');
  assert.equal(match?.winner, 0);
  assert.equal(s.phase, 'result');
  for (let k = 0; k <= MATCH.resultWait; k++) step(s, IDLE);
  assert.ok(step(s, press(B('Start'))).some((e) => e.type === 'title'));
  checks += 3;
}

// Time up: the fighter with more health wins; equal health is a draw for both.
{
  const s = fight(-100, 100);
  s.clock = 1;
  s.fighters[1].hp = 50;
  assert.ok(step(s, IDLE).some((e) => e.type === 'timeup' && e.winner === 0));
  assert.ok(s.timeUp);
  const t = fight(-100, 100);
  t.clock = 1;
  assert.ok(step(t, IDLE).some((e) => e.type === 'timeup' && e.winner === 2));
  checks += 3;
}

// The special: down, down-forward, forward + Punch throws; Punch alone punches; the
// motion runs out if Punch comes too late.
{
  const run = (frames) => {
    const s = fight(-150, 100);
    let prev = 0;
    for (const held of frames) {
      step(s, press(held, prev));
      prev = held;
    }
    return s;
  };
  const motion = [B('Down'), B('Down', 'Right'), B('Right', 'Punch')];
  let s = run(motion);
  assert.equal(s.fighters[0].move, 'special');
  assert.equal(
    run([B('Down'), B('Right', 'Punch')]).fighters[0].move,
    'special',
    'no diagonal needed',
  );
  assert.equal(run([B('Punch')]).fighters[0].move, 'punch');
  const late = [
    B('Down'),
    B('Down', 'Right'),
    B('Right'),
    ...Array(MATCH.motionFrames + 2).fill(0),
    B('Punch'),
  ];
  assert.equal(run(late).fighters[0].move, 'punch', 'the motion runs out');
  for (let k = 0; k < SHOT.spawnAt; k++) step(s, IDLE);
  assert.equal(s.shots.length, 1, 'the shot leaves the hand');
  assert.equal(s.shots[0].vx, SHOT.speed);
  // It flies to the CPU and hits; a second throw while it flies is a punch.
  let hit = null;
  for (let k = 0; k < 80 && !hit; k++) hit = step(s, IDLE).find((e) => e.type === 'hit');
  assert.equal(hit?.damage, MOVES.special.damage);
  assert.equal(s.shots.length, 0);
  checks += 7;
}

// Chip damage: a blocked shot still takes a little.
{
  const s = fight(-150, 100);
  s.ai.plan = 'guard'; // the CPU holds back
  s.shots.push({ owner: 0, x: 80 * SUB, vx: SHOT.speed, life: 50 });
  const events = [];
  for (let k = 0; k < 10 && !events.length; k++)
    events.push(...step(s, IDLE).filter((e) => e.type === 'block'));
  assert.equal(events.length, 1);
  assert.equal(s.fighters[1].hp, MATCH.hp - MOVES.special.chip);
  checks += 2;
}

// The pushbox keeps the fighters apart, even when one walks into the other.
{
  const s = fight(0, 10);
  for (let k = 0; k < 20; k++) step(s, { held: B('Right') });
  assert.ok(s.fighters[1].x - s.fighters[0].x >= 2 * BODY.push * SUB - 1, 'bodies apart');
  checks += 1;
}

// A slide stopped by the wall pushes the attacker back instead.
{
  const s = fight(ARENA.wall - 50, ARENA.wall);
  attack(s, 0, 'kick');
  attacks(s, []);
  const x0 = s.fighters[0].x;
  for (let k = 0; k < 10; k++) step(s, IDLE);
  assert.equal(s.fighters[1].x, ARENA.wall * SUB, 'the defender stays at the wall');
  assert.ok(s.fighters[0].x < x0, 'the attacker slides back');
  checks += 2;
}

// The CPU's choices come from the seed: the same seed plays the same way.
{
  const play = (seed) => {
    const s = initState(seed);
    step(s, press(B('Start')));
    for (let k = 0; k < 900; k++) step(s, IDLE);
    return JSON.stringify(s.fighters[1]);
  };
  assert.equal(play(3), play(3));
  assert.notEqual(play(3), play(4));
  checks += 2;
}

console.log(`PASS lantern-duel rules: ${checks} checks`);
