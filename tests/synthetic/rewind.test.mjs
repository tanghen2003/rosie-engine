// 0.14.0: GameHarness.rewindTo, ReplaySession rewind / saveState / loadState, log truncate.
import assert from 'node:assert/strict';
import { GameHarness, ReplaySession, InputLog, HashLog, replayHashes } from '@rosie-engine/core';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, m) => (assert.throws(f, m), checks++);

// A made-up game: a counter that integrates input; a run starts at x = 3 and ends at x = 9.
const output = () => ({
  frames: 0,
  snapshot() {
    return { frames: this.frames };
  },
  restore(d) {
    this.frames = d.frames;
  },
});
const Game = {
  init: (seed) => ({ x: 0, t: 0, seed }),
  step(s, input) {
    s.t++;
    s.x += input;
    const events = [];
    if (s.x === 3) events.push('start');
    if (s.x === 9) events.push('end');
    return events;
  },
  present: (_s, _e, out) => void out.frames++,
  snapshot: (s) => ({ ...s }),
  restore: (d) => ({ ...d }),
};
const NoRestore = { ...Game, restore: undefined };

// ---- logs ----
{
  const log = new InputLog();
  [1, { held: 2 }, { held: 3, commands: ['x'] }, 4].forEach((v) => log.push(v));
  log.truncate(2);
  eq(log.toArray(), [1, { held: 2 }], 'InputLog truncate');
  log.push({ held: 9, commands: ['y'] });
  eq(log.at(2), { held: 9, commands: ['y'] }, 'a side-table entry after truncate is the new one');
  throws(() => log.truncate(4), RangeError);
  const h = new HashLog();
  ['0123456789abcdef', 'other', 'fedcba9876543210'].forEach((x) => h.push(x));
  h.truncate(1);
  h.push('again');
  eq([h.length, h.at(0), h.at(1)], [2, '0123456789abcdef', 'again'], 'HashLog truncate');
  throws(() => h.truncate(-1), RangeError);
}

// ---- GameHarness.rewindTo ----
{
  const out = output();
  const h = new GameHarness(Game, out, 5);
  for (let i = 0; i < 4; i++) h.advance(1);
  const at4 = h.snapshot({ tape: false });
  for (let i = 0; i < 4; i++) h.advance(2);
  h.rewindTo(at4);
  eq(
    [h.frame, h.state.x, h.tape.inputs, out.frames],
    [4, 4, [1, 1, 1, 1], 4],
    'state, tape, output',
  );
  h.advance(5);
  eq(h.tape.inputs, [1, 1, 1, 1, 5], 'a new branch');
  eq(replayHashes(Game, h.tape).at(-1), h.hash(), 'the branch replays');
  throws(() => h.rewindTo({ ...at4, frame: 99 }), RangeError);
  throws(() => h.rewindTo({ ...at4, seed: 6 }), /another run/);
  throws(() => new GameHarness(NoRestore, output(), 5).rewindTo(at4), /restore/);
}

// ---- ReplaySession rewind ----
function session(extra = {}) {
  let next = 1;
  const s = new ReplaySession({
    game: Game,
    output: output(),
    createOutput: output,
    seed: 1,
    frameMs: 10,
    readInput: () => next,
    idleInput: 0,
    isRunStart: (e) => e.includes('start'),
    isRunEnd: (e) => e.includes('end'),
    rewind: { every: 4, keep: 3 },
    ...extra,
  });
  // Runs n live frames of 10 ms. The first pump at an unchanged time only sets the clock's
  // reference (needed after rewind and loadState, which restart timing).
  let t = 1000;
  const play = (n) => {
    s.pump(t);
    for (let i = 0; i < n; i++) s.pump((t += 10));
  };
  return { s, play, set: (v) => (next = v) };
}
{
  throws(() => session({ game: NoRestore }), /restore/);
  throws(() => session({ rewind: { every: 0, keep: 1 } }), RangeError);
  const { s, play } = session();
  eq(s.rewindable, 0, 'nothing to rewind at frame 0');
  play(10);
  eq(s.harness.frame, 10);
  eq(s.rewindable, 10, 'points at 0, 4, 8: back to 0');
  play(5); // 15 frames; points 4, 8, 12
  eq(s.rewindable, 11, 'keep 3: oldest point is frame 4');
  eq(s.rewind(3), 3, 'back 3 frames');
  eq([s.harness.frame, s.hashCount, s.harness.state.x], [12, 12, 12]);
  eq(s.rewind(100), 8, 'stops at the oldest point');
  eq([s.harness.frame, s.rewindable], [4, 0]);
  eq(s.verify().divergence, 0, 'the truncated session verifies');
  ok(!s.canWatch, 'the run that ended at frame 9 is gone');
  throws(() => session({ rewind: undefined }).s.rewind(1), /not enabled/);
}
{
  // A finished run is kept when the rewind lands after its end; one cut before it becomes
  // in progress again, and ends anew on the new branch.
  const { s, play, set } = session({ endTail: 0 });
  play(12); // x = 12, run 3..9 finished
  ok(s.canWatch, 'run finished');
  s.rewind(2);
  ok(s.canWatch, 'rewinding after the end keeps it');
  s.rewind(4); // frame 6: run in progress again
  ok(!s.canWatch, 'cut inside the run');
  set(3);
  play(1); // x: 6 → 9
  ok(s.canWatch, 'it ends again on the new branch');
  ok(s.startReplay(), 'and can be watched');
  eq(s.rewind(1), 0, 'no rewind during a replay');
  s.stopReplay();
}
{
  // A verify job started before a rewind checks only frames that still exist.
  const { s, play } = session();
  play(10);
  const job = s.startVerify();
  s.rewind(5);
  const r = job.step(Infinity);
  eq([r.frames, r.divergence], [5, 0], 'stops at the cut');
}

// ---- saveState / loadState ----
{
  const { s: a, play: playA } = session();
  playA(7);
  const save = JSON.parse(JSON.stringify(a.saveState()));
  const { s: b, play: playB } = session();
  playB(2);
  const before = b.harness;
  ok(b.loadState(save), 'loaded');
  ok(b.harness !== before, 'a new live harness');
  eq([b.harness.frame, b.hashCount, b.lastHash], [7, 7, a.lastHash], 'same run, same hashes');
  eq(b.output.frames, a.output.frames, 'the output snapshot is restored');
  playB(4);
  eq(b.verify().divergence, 0, 'continues and verifies');
  eq(b.rewind(2), 2, 'rewind works after a load');
  throws(() => b.loadState({ ...save, state: { ...save.state, x: 99 } }), /does not match/);
  throws(() => b.loadState({ ...save, tapeStart: 1, inputs: save.inputs.slice(1) }), /whole tape/);
}

console.log(`rewind: ${checks} checks`);
