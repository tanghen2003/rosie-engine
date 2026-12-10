// 0.8.0: what an existing game needs to use the replay tools, from a pilot on a real game:
// a start that is not one number, asynchronous loading, its own input type in tapes, and
// replay without a restore function.
import assert from 'node:assert/strict';
import {
  GameHarness,
  ReplaySession,
  replayHashes,
  firstDivergence,
  prepareGame,
  isPrepared,
  recordBehavior,
  encodeTape,
  decodeTape,
  TAPE_VERSION,
  GENERIC_TAPE_VERSION,
} from '@rosie-engine/core';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, kind, m) => (assert.throws(f, kind, m), checks++);
const rejects = async (p, m) => (await assert.rejects(p, m), checks++);

// A game in the shape of the pilot's: the start is the run's identity (level, difficulty,
// two seeds); levels are "loaded" asynchronously; input is an ordered list of key actions;
// there is no restore. `prepare` counts how often it runs.
const prepared = new Map();
const prepares = [];
const Shaped = {
  async prepare(start) {
    prepares.push(start.level);
    await new Promise((r) => setTimeout(r, 1));
    if (start.level === 'broken') throw new Error('asset missing');
    prepared.set(start.level, { width: start.level.length * 10 });
  },
  init(start) {
    const level = prepared.get(start.level);
    if (!level) throw new Error('init before prepare');
    start.level = 'mutated by init'; // must not reach the harness's copy
    return { x: start.seeds[0], rng: start.seeds[1], width: level.width, keys: [], log: 0 };
  },
  step(st, actions) {
    const events = [];
    for (const a of actions) {
      if (a.kind === 'key' && !a.down && a.code === 'ArrowRight') events.push('release');
      if (a.kind === 'reset') events.push('reset');
      if (a.kind === 'key') {
        st.keys = a.down ? [...st.keys, a.code] : st.keys.filter((k) => k !== a.code);
        st.log++;
      } else if (a.kind === 'reset') st.x = 0;
    }
    st.rng = (st.rng * 1103515245 + 12345) & 0x7fffffff;
    if (st.keys.includes('ArrowRight')) st.x = (st.x + 1 + (st.rng & 1)) % st.width;
    if (st.x === 0) events.push('wrapped');
    return events;
  },
  present(st, events, out) {
    out.frames = (out.frames ?? 0) + 1;
    out.lastX = st.x;
    if (events.length) out.wraps = (out.wraps ?? 0) + 1;
  },
  snapshot: (st) => ({ ...st, keys: [...st.keys] }),
};
const start = { level: 'tower', difficulty: 2, seeds: [3, 19] };
const key = (code, down, repeat = false) => ({ kind: 'key', code, down, repeat });
const script = [
  [key('ArrowRight', true)],
  [],
  [],
  [key('KeyZ', true), key('KeyZ', false)], // pressed and released within one frame
  [],
  [key('ArrowRight', true, true)],
  [{ kind: 'reset' }],
  [],
  [key('ArrowRight', false)],
  [],
];

// ---- C: prepare before init ----
{
  throws(() => new GameHarness(Shaped, {}, start), Error, 'a game with prepare needs it first');
  ok(!isPrepared(Shaped, start));
  await Promise.all([prepareGame(Shaped, start), prepareGame(Shaped, { ...start })]);
  await prepareGame(Shaped, { seeds: [3, 19], difficulty: 2, level: 'tower' }); // same start
  eq(prepares, ['tower'], 'once per distinct start, concurrent calls share it');
  ok(isPrepared(Shaped, start));
  await rejects(prepareGame(Shaped, { ...start, level: 'broken' }), 'a failure propagates');
  await rejects(prepareGame(Shaped, { ...start, level: 'broken' }), 'and is retried, not cached');
  eq(prepares.filter((l) => l === 'broken').length, 2);
  const h = await GameHarness.create(Shaped, {}, { ...start, level: 'spire' });
  eq([h.frame, prepares.at(-1)], [0, 'spire'], 'create prepares, then constructs');
  throws(
    () => replayHashes(Shaped, { seed: { ...start, level: 'other' }, inputs: [] }),
    Error,
    'replayHashes needs preparation too',
  );
  throws(
    () => new GameHarness(Shaped, {}, { level: 'tower', f: () => 0 }),
    TypeError,
    'start is plain data',
  );
}

// ---- B: the start is the run's identity, not one number ----
{
  const h = new GameHarness(Shaped, {}, start);
  eq(h.seed, start, 'init got a copy: its mutation did not reach the harness');
  const copy = h.seed;
  copy.level = 'changed';
  eq(h.seed.level, 'tower', 'seed is returned as a copy');
  for (const a of script) h.advance(a);
  eq(h.tape.seed, start);
  eq(firstDivergence(replayHashes(Shaped, h.tape), replayHashes(Shaped, h.tape)), 0);
  const other = { ...start, seeds: [3, 20] };
  await prepareGame(Shaped, other);
  ok(
    firstDivergence(
      replayHashes(Shaped, h.tape),
      replayHashes(Shaped, { ...h.tape, seed: other }),
    ) > 0,
    'the second seed is part of the identity',
  );
  const out = recordBehavior(
    Shaped,
    () => ({}),
    start,
    script,
    (o) => String(o.lastX),
  );
  eq(out.length, script.length);
}

// ---- A: tapes hold the game's own input and start ----
{
  const h = new GameHarness(Shaped, {}, start);
  const long = [
    ...script,
    ...Array(1000).fill([]),
    [key('ArrowRight', true)],
    ...Array(500).fill([]),
  ];
  for (const a of long) h.advance(a);
  const file = JSON.parse(JSON.stringify(encodeTape(h.tape)));
  eq([file.version, file.seed], [GENERIC_TAPE_VERSION, start]);
  ok(file.frames.length < 20, `run-length: ${long.length} frames in ${file.frames.length} entries`);
  const validActions = (v) => {
    if (!Array.isArray(v)) throw new RangeError('actions');
    return v;
  };
  const decoded = decodeTape(file, { input: validActions, start: (v) => v });
  eq(decoded, h.tape, 'round trip is lossless: order, repeat flags, same-frame press and release');
  decoded.inputs[1].push(key('x', true));
  eq(decoded.inputs[2], [], 'decoded runs are independent copies');
  eq(
    replayHashes(Shaped, decodeTape(file, { input: validActions, start: (v) => v })),
    replayHashes(Shaped, h.tape),
  );
  // Equality is canonical: the same object with keys in another order continues a run.
  const runs = encodeTape({
    seed: 1,
    inputs: [
      { a: 1, b: 2 },
      { b: 2, a: 1 },
    ],
  }).frames;
  eq(runs, [[2, { a: 1, b: 2 }]]);
  // Default decoding still expects FrameInput, so a generic tape needs its validators.
  throws(() => decodeTape(file), RangeError, 'default: integer seed');
  throws(() => decodeTape({ ...file, seed: 1 }), RangeError, 'default: FrameInput frames');
  // FrameInput tapes with a number seed are still version 2, byte for byte.
  eq(encodeTape({ seed: 4, inputs: [{ held: 1 }, { held: 1 }] }), {
    format: 'retro-engine-tape',
    version: TAPE_VERSION,
    seed: 4,
    frames: [[2, 1]],
  });
  eq(
    encodeTape({ seed: { a: 1 }, inputs: [{ held: 1 }] }).version,
    GENERIC_TAPE_VERSION,
    'a non-number start needs version 3',
  );
  // Malformed generic tapes are refused.
  const v3 = (frames, seed = 0) => ({ format: 'retro-engine-tape', version: 3, seed, frames });
  const any = { input: (v) => v, start: (v) => v };
  throws(() => decodeTape(v3('x'), any), RangeError, 'frames must be a list');
  throws(() => decodeTape(v3([[0, []]]), any), RangeError, 'count of at least 1');
  throws(() => decodeTape(v3([[1, [], 3]]), any), RangeError, 'two-element runs');
  throws(
    () => decodeTape(v3([[1e9, []]]), { ...any, maxFrames: 100 }),
    RangeError,
    'length cap before allocating',
  );
  throws(() => decodeTape({ ...v3([]), seed: undefined }, any), RangeError, 'needs a start');
  throws(() => decodeTape(v3([[1, { n: 1n }]]), any), Error, 'plain data only');
  throws(
    () => encodeTape({ seed: 0, inputs: [{ f() {} }] }),
    Error,
    'encode refuses non-plain input',
  );
}

// ---- D: replay and restore without a restore function ----
{
  const h = new GameHarness(Shaped, {}, start);
  for (const a of script) h.advance(a);
  throws(() => h.snapshot({ tape: false }), RangeError, 'no tapeless snapshot without restore');
  const snap = JSON.parse(JSON.stringify(h.snapshot()));
  const out = {};
  const r = GameHarness.restore(Shaped, out, snap);
  eq([r.frame, r.hash(), r.tape], [h.frame, h.hash(), h.tape], 're-simulated to the same state');
  eq([out.frames, out.lastX], [script.length + 1, h.state.x], 'output presented as in live play');
  r.advance([]);
  h.advance([]);
  eq(r.hash(), h.hash(), 'and continues the same');
  throws(
    () => GameHarness.restore(Shaped, {}, { ...snap, state: { ...snap.state, x: 99 } }),
    Error,
    'a snapshot whose tape does not reach its state is refused',
  );
  throws(
    () => GameHarness.restore(Shaped, {}, { ...snap, inputs: [], tapeStart: snap.frame }),
    RangeError,
  );
  throws(
    () => GameHarness.replay(Shaped, {}, start, 3, () => undefined),
    RangeError,
    'missing input',
  );

  // ReplaySession on the same game: verify, then watch the last run, re-simulated.
  let k = 0;
  const live = [...script, ...script, ...script];
  const s = await ReplaySession.create({
    game: Shaped,
    output: {},
    createOutput: () => ({}),
    seed: start,
    frameMs: 10,
    readInput: () => live[k++] ?? [],
    idleInput: [],
    isRunStart: (e) => e.includes('reset'),
    isRunEnd: (e) => e.includes('release'),
    now: () => 0,
  });
  s.pump(1);
  for (let t = 51; t <= 301; t += 50) s.pump(t); // 30 frames (the clock catches up 100 ms at most)
  const v = s.verify();
  eq([v.frames, v.divergence, v.seed], [30, 0, start], 'verify with an object start');
  ok(s.canWatch, 'runs 7-9, 17-19, 27-29: the last one can be watched');
  let ended = null;
  s.onReplayEnd = (res) => (ended = res);
  ok(s.startReplay(), 'replay starts by re-simulating to the run start');
  eq(s.activeHarness.frame, 27, 'reached the run start (frame 27)');
  for (let t = 5000; t <= 6000; t += 50) s.pump(t);
  eq([ended.frames, ended.matched, ended.compared], [2, 2, 2], 'every replayed frame matches');
  ok(
    s.playTape(
      s.harness.tape,
      Array.from({ length: s.hashCount }, (_, i) => s.hashAt(i)),
    ),
  );
  s.stopReplay();
  throws(
    () =>
      new ReplaySession({
        game: Shaped,
        output: {},
        createOutput: () => ({}),
        seed: { ...start, level: 'unloaded' },
        frameMs: 10,
        readInput: () => [],
        idleInput: [],
      }),
    Error,
    'the constructor needs a prepared start; create() prepares',
  );
}

// ---- Games with number seeds and restore are unchanged ----
{
  const Counter = {
    init: (seed) => ({ n: seed }),
    step: (st, i) => ((st.n += i), []),
    present() {},
    snapshot: (st) => ({ ...st }),
    restore: (d) => ({ ...d }),
  };
  const h = new GameHarness(Counter, {});
  eq(h.seed, 0, 'default start is seed 0');
  h.advance(2);
  const light = h.snapshot({ tape: false });
  eq(GameHarness.restore(Counter, {}, light).hash(), h.hash(), 'direct restore still used');
  ok(isPrepared(Counter, 0), 'a game without prepare is always prepared');
}

console.log(`PASS existing games (${checks} checks)`);
