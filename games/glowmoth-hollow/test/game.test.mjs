// Glowmoth Hollow: the bot plays to the door; the picture keeps to STYLE_NES_LOOSE on every
// frame; replays, rewinds and snapshots are exact; and the rules (jumps, stomps, spikes,
// seeds, checkpoints) behave.
import assert from 'node:assert/strict';
import { GameHarness, ReplaySession, fnv32 } from '@rosie-engine/core';
import { Stage, checkOnly } from '@rosie-engine/render2d';
import { STYLE_NES, STYLE_NES_LOOSE } from '@rosie-engine/nes/render2d';
import { GlowmothHollow, LEVEL, PAD, createState } from '../dist/index.js';
import { createBot } from './bot.mjs';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const newStage = () => new Stage(256, 240, STYLE_NES_LOOSE);
const A = PAD.bit('A'),
  RIGHT = PAD.bit('Right'),
  LEFT = PAD.bit('Left'),
  START = PAD.bit('Start');

// Plays the bot until the clear screen and back to the title. Returns the harness and what
// happened.
function botRun(stage = newStage(), each = () => {}) {
  const h = new GameHarness(GlowmothHollow, stage, 0);
  const bot = createBot();
  const events = [];
  for (let f = 0; f < 4000; f++) {
    const ev = h.advance(bot(h.state));
    for (const e of ev) events.push({ frame: h.frame, ...e });
    each(h, stage);
    if (ev.some((e) => e.type === 'title')) break;
  }
  return { h, events };
}

// ---- the bot plays to the door, in strict style ----
{
  const strict = [];
  const nes = new Stage(256, 240, checkOnly(STYLE_NES));
  const nesRules = new Set();
  const { h, events } = botRun(newStage(), (h, stage) => {
    if (stage.violations.length) strict.push([h.frame, stage.violations]);
    GlowmothHollow.present(h.state, [], nes);
    for (const v of nes.violations) nesRules.add(v.rule);
  });
  const clear = events.find((e) => e.type === 'clear');
  ok(clear, 'the bot reaches the door');
  ok(clear.frame < 2000, `in ${clear.frame} frames`);
  const deaths = events.filter((e) => e.type === 'die').length;
  ok(deaths <= 2, `with ${deaths} deaths`);
  eq(
    events.filter((e) => e.type === 'checkpoint').map((e) => e.index),
    [0, 1, 2, 3],
    'every lantern, in order',
  );
  ok(events.filter((e) => e.type === 'stomp').length >= 3, 'stomping beetles on the way');
  eq(strict, [], 'no STYLE_NES_LOOSE violations on any frame');
  eq([...nesRules].sort(), ['scale'], 'strict NES would only object to the scaled title letters');
  eq([h.state.scene, h.state.best], ['title', clear.time], 'back on the title, with the best time');
}

// ---- determinism: replay, rewind, snapshots ----
{
  const { h } = botRun();
  const tape = h.tape;
  let i = 0;
  const session = new ReplaySession({
    game: GlowmothHollow,
    output: newStage(),
    createOutput: newStage,
    seed: 0,
    frameMs: 10,
    readInput: () => tape.inputs[i++] ?? { held: 0 },
    idleInput: { held: 0 },
    rewind: { every: 30, keep: 20 },
  });
  let t = 0;
  session.pump(t);
  while (i < 900) session.pump((t += 10));
  eq(session.verify().divergence, 0, 'the run re-simulates identically');
  const at = session.harness.frame;
  ok(session.rewind(200) > 0);
  const back = session.harness.frame;
  const fresh = new GameHarness(GlowmothHollow, newStage(), 0);
  for (let f = 0; f < back; f++) fresh.advance(tape.inputs[f]);
  GlowmothHollow.present(fresh.state, [], fresh.output ?? newStage());
  const ref = newStage();
  GlowmothHollow.present(fresh.state, [], ref);
  eq(
    fnv32(session.output.render()),
    fnv32(ref.render()),
    `after rewinding ${at - back} frames the picture matches frame ${back}`,
  );
  const snap = JSON.parse(JSON.stringify(GlowmothHollow.snapshot(fresh.state)));
  eq(GlowmothHollow.snapshot(GlowmothHollow.restore(snap)), snap, 'snapshots survive JSON');
}

// ---- rules ----
const play = () => {
  const s = createState();
  GlowmothHollow.step(s, { held: START });
  GlowmothHollow.step(s, { held: 0 });
  for (let f = 0; f < 30; f++) GlowmothHollow.step(s, { held: 0 }); // land
  return s;
};
const run = (s, held, n) => {
  const out = [];
  for (let f = 0; f < n; f++) out.push(...GlowmothHollow.step(s, { held }));
  return out;
};
{
  const s = play();
  eq([s.scene, s.hero.onGround], ['play', true], 'Start begins; the moth lands');
  const y0 = s.hero.y;
  eq(
    run(s, A, 1).map((e) => e.type),
    ['jump'],
  );
  run(s, A, 20);
  const full = y0 - s.hero.y;
  const t = play();
  run(t, A, 2);
  run(t, 0, 19);
  ok(full - (y0 - t.hero.y) > 100, 'letting go of A early makes a lower jump');
  // Holding A does not jump again on landing: a jump needs a new press.
  const u = play();
  const jumps = run(u, A, 120).filter((e) => e.type === 'jump').length;
  eq(jumps, 1, 'one jump per press');
  // A press just before landing still jumps (buffer).
  const v = play();
  run(v, A, 1);
  run(v, 0, 1);
  let landedIn = 0;
  while (!v.hero.onGround && landedIn < 100) (GlowmothHollow.step(v, { held: 0 }), landedIn++);
  const w = play();
  run(w, A, 1);
  run(w, 0, landedIn - 2);
  eq(run(w, A, 4).filter((e) => e.type === 'jump').length, 1, 'pressed early, jumps on landing');
  // Walls stop the moth: the left edge of the hollow.
  const x = play();
  run(x, LEFT, 120);
  eq(x.hero.x, 0, 'the side wall');
}
{
  // Walking into a beetle hurts; landing on it stomps it.
  const s = play();
  const b = s.beetles[0];
  b.x = s.hero.x + 20 * 16;
  b.dir = -1;
  const ev = run(s, 0, 40).map((e) => e.type);
  ok(ev.includes('die') && s.deaths === 1, 'a beetle walks into the moth');
  b.alive = false; // so it cannot catch the moth again at the start
  run(s, 0, 60);
  eq([s.hero.dead, s.hero.x >> 4], [0, LEVEL.start[0] * 8], 'back at the start after the pause');
  const t = play();
  const bt = t.beetles[0];
  bt.x = t.hero.x;
  t.hero.y -= 40 * 16;
  t.hero.onGround = false;
  const stomp = run(t, 0, 30).map((e) => e.type);
  ok(stomp.includes('stomp') && !stomp.includes('die') && !bt.alive, 'coming down on it stomps it');
  // Spikes and falling out of the hollow.
  const u = play();
  const [sc, , sr] = LEVEL.spikes[0];
  u.hero.x = sc * 8 * 16;
  u.hero.y = (sr * 8 - 14) * 16;
  ok(
    run(u, 0, 10).some((e) => e.type === 'die'),
    'spikes',
  );
  const v = play();
  v.hero.x = 32 * 8 * 16;
  ok(
    run(v, 0, 120).some((e) => e.type === 'die'),
    'falling into a gap',
  );
  // Seeds count once; checkpoints move the respawn point.
  const w = play();
  const [c0, r0] = LEVEL.seeds[0];
  w.hero.x = c0 * 8 * 16;
  w.hero.y = (r0 * 8 - 4) * 16;
  const got = run(w, 0, 30).filter((e) => e.type === 'seed');
  eq([got.length, w.taken, w.seeds[0]], [1, 1, true]);
  w.hero.x = (LEVEL.checkpoints[1] * 8 + 4) * 16;
  w.hero.y = 0;
  eq(
    run(w, 0, 2)
      .filter((e) => e.type === 'checkpoint')
      .map((e) => e.index),
    [0, 1],
    'passing a lantern lights the ones before it',
  );
}

console.log(`glowmoth-hollow: ${checks} checks`);
