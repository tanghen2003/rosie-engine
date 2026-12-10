// 0.4.0: tape files, behaviour recording, ReplaySession.
import assert from 'node:assert/strict';
import {
  encodeTape,
  decodeTape,
  TAPE_FORMAT,
  DEFAULT_MAX_TAPE_FRAMES,
  fnv32,
  recordBehavior,
  firstBehaviorDifference,
  ReplaySession,
  GameHarness,
  stateHash,
  InputLog,
  HashLog,
} from '@rosie-engine/core';
import { NesConsole, observeNesConsole } from '@rosie-engine/nes';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, m) => (assert.throws(f, RangeError, m), checks++);

// ---- tape files ----
{
  const inputs = [
    ...Array(500).fill({ held: 0 }),
    { held: 1, edges: [{ button: 1, down: true }] },
    ...Array(300).fill({ held: 1 }),
    {
      held: 0,
      edges: [
        { button: 8, down: true },
        { button: 8, down: false },
        { button: 1, down: false },
      ],
      commands: ['reset'],
    },
    { held: 0 },
  ];
  const tape = { seed: 77, inputs };
  const file = encodeTape(tape);
  eq(
    [file.format, file.version, file.seed, file.frames.length],
    [TAPE_FORMAT, 2, 77, 5],
    'runs collapse',
  );
  eq(decodeTape(JSON.parse(JSON.stringify(file))), tape, 'round trip through JSON');
  ok(JSON.stringify(file).length * 20 < JSON.stringify(tape).length, 'at least 20x smaller here');
  eq(
    decodeTape({ seed: 3, inputs: [0, 1, 1, 0] }).inputs,
    [
      { held: 0 },
      { held: 1, edges: [{ button: 1, down: true }] },
      { held: 1 },
      { held: 0, edges: [{ button: 1, down: false }] },
    ],
    'version 1 mask tapes convert',
  );
  eq(
    decodeTape({ seed: 3, inputs: [{ held: 2 }] }),
    { seed: 3, inputs: [{ held: 2 }] },
    'raw FrameInput tapes',
  );
  throws(
    () => decodeTape({ format: TAPE_FORMAT, version: 9, seed: 1, frames: [] }),
    'future version',
  );
  throws(() => decodeTape({ seed: 1.5, inputs: [] }), 'bad seed');
  throws(
    () => decodeTape({ format: TAPE_FORMAT, version: 2, seed: 1, frames: [[0, 1]] }),
    'empty run',
  );
  throws(
    () => decodeTape({ format: TAPE_FORMAT, version: 2, seed: 1, frames: [{ h: 0, e: [1] }] }),
    'odd edges',
  );
  throws(
    () => decodeTape({ format: TAPE_FORMAT, version: 2, seed: 1, frames: [{ h: 0, e: [3, 1] }] }),
    'edge not one bit',
  );
  throws(() => decodeTape(null));
  // 0.4.2: malformed fields are refused instead of reinterpreted, and length is capped.
  const v2 = (frames) => ({ format: TAPE_FORMAT, version: 2, seed: 1, frames });
  throws(() => decodeTape(v2([{ h: 0, c: 'reset' }])), 'commands must be an array');
  throws(() => decodeTape(v2([{ h: 0, e: [1, 7] }])), 'edge direction must be 0 or 1');
  throws(() => decodeTape({ seed: 1, inputs: [{ held: 0, commands: 'reset' }] }), 'raw commands');
  throws(() => decodeTape(v2([[1e9, 0]])), 'a huge run is refused before allocating');
  throws(() => decodeTape(v2([[2, 0], { h: 0 }]), { maxFrames: 2 }), 'single frames count too');
  throws(() => decodeTape({ seed: 1, inputs: [0, 0, 0] }, { maxFrames: 2 }), 'version 1 too');
  eq(decodeTape(v2([[2, 0]]), { maxFrames: 2 }).inputs.length, 2, 'exactly the limit is fine');
  eq(DEFAULT_MAX_TAPE_FRAMES, 10_000_000);
  throws(() => encodeTape({ seed: 0, inputs: [{ held: -1 }] }), 'encode validates');
}

// ---- behaviour recording ----
eq([fnv32([]), fnv32([0x61])], ['811c9dc5', 'e40c292c'], 'FNV-1a test vectors');
const Walker = {
  init: (seed) => ({ x: seed, frame: 0 }),
  step(s, input) {
    s.frame++;
    s.x += input;
    return s.x % 5 === 0 ? ['five'] : [];
  },
  present(s, events, out) {
    out.log.push(`${s.x}:${events.join(',')}`);
  },
  snapshot: (s) => ({ ...s }),
  restore: (d) => ({ ...d }),
};
{
  const obs = recordBehavior(
    Walker,
    () => ({ log: [] }),
    0,
    [1, 2, 2, 0],
    (out, ev, f) => `${f}|${out.log.at(-1)}|${ev.length}`,
  );
  eq(obs, ['1|1:|0', '2|3:|0', '3|5:five|1', '4|5:five|1']);
  eq(firstBehaviorDifference(obs, obs), null);
  eq(firstBehaviorDifference(obs, [...obs.slice(0, 2), 'x']), {
    frame: 3,
    expected: obs[2],
    actual: 'x',
  });
  eq(firstBehaviorDifference(obs, obs.slice(0, 3)).frame, 4, 'length difference');
  const pal = Array.from({ length: 64 }, (_, i) => [i, i, i]);
  const c = new NesConsole(pal);
  c.apu.playMusic('song');
  c.apu.playSfx({ id: 'beep', priority: 1, mask: 1, frames: 5 });
  ok(
    /^[0-9a-f]{8}\|a,b\|songtrue\|beep$/.test(observeNesConsole(c, ['a', 'b'])),
    'NES observation format',
  );
}

// ---- ReplaySession ----
{
  // A game whose runs start on input 9 and end when x passes 20.
  const Runner = {
    init: (seed) => ({ x: 0, seed, running: false }),
    step(s, input) {
      if (!s.running) {
        if (input !== 9) return [];
        s.running = true;
        s.x = 0;
        return ['start'];
      }
      s.x += input;
      if (s.x > 20) {
        s.running = false;
        return ['end'];
      }
      return [];
    },
    present(s, _e, out) {
      out.x = s.x;
    },
    snapshot: (s) => ({ ...s }),
    restore: (d) => ({ ...d }),
  };
  const script = [0, 9, 3, 4, 5, 6, 7, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  let k = 0;
  const outputs = [];
  const seen = [];
  const s = new ReplaySession({
    game: Runner,
    output: { x: -1 },
    createOutput: () => (outputs.push({ x: -1 }), outputs.at(-1)),
    seed: 5,
    frameMs: 10,
    readInput: () => script[k++] ?? 0,
    idleInput: 0,
    isRunStart: (e) => e.includes('start'),
    isRunEnd: (e) => e.includes('end'),
    endTail: 3,
    onFrame: (e, h) => seen.push(h.frame),
    now: () => 0,
  });
  eq(s.output.x, 0, 'initial present');
  ok(!s.canWatch && !s.startReplay(), 'nothing to watch yet');
  s.pump(1000);
  eq(s.pump(1065), 6);
  eq([s.hashCount, seen], [6, [1, 2, 3, 4, 5, 6]]);
  eq(
    [s.hashAt(5), s.lastHash, s.hashAt(6), s.hashAt(-1)],
    [s.harness.hash(), s.harness.hash(), undefined, undefined],
  );
  ok(!s.canWatch, 'the run has not ended yet');
  s.pump(1105); // frames 7-10: run ends at 7, tail until 10
  ok(s.canWatch, 'the finished run can be watched once its tail is recorded');
  const v = s.verify();
  eq([v.frames, v.divergence, v.seed, v.finalHash], [10, 0, 5, s.lastHash]);
  // Incremental verification gives the same result as verify(), in slices.
  const job = s.startVerify();
  eq([job.frames, job.checked], [10, 0]);
  const whole = job.step(Infinity);
  eq([whole.frames, whole.divergence, whole.finalHash], [v.frames, 0, v.finalHash]);
  eq(job.step(0), whole, 'a finished job keeps its result');
  let ended = null;
  s.onReplayEnd = (r) => (ended = r);
  ok(s.startReplay(), 'replay starts');
  ok(
    s.output === outputs[0] && s.replaying.frame === 2,
    'replay shows its own output from the run start',
  );
  const liveFrame = s.harness.frame;
  s.pump(5000); // replay clock starts
  s.pump(5200); // runs past the end
  eq(
    [ended.frames, ended.matched, ended.compared],
    [8, 8, 8],
    'every replayed frame matches the live hashes',
  );
  eq(ended.finalHash, s.hashAt(9), 'final hash of the replay is the live hash at its end');
  eq(
    [s.replaying, s.output.x >= 0, s.harness.frame],
    [null, true, liveFrame],
    'back to live; live did not advance',
  );
  s.pump(9000);
  eq(s.pump(9010), 1, 'no burst of catch-up frames after the replay');
  eq(s.stopReplay(), null);
  const restored = GameHarness.restore(Runner, {}, s.harness.snapshot());
  eq(restored.hash(), s.harness.hash());
}

// ---- A game that is not deterministic is caught at the first differing frame ----
{
  let drift = 0; // outside the state: changing it changes what step does
  const impure = {
    init: () => ({ n: 0 }),
    step: (st) => ((st.n += st.n >= 3 ? 1 + drift : 1), []),
    present() {},
    snapshot: (st) => ({ ...st }),
    restore: (d) => ({ ...d }),
  };
  const s = new ReplaySession({
    game: impure,
    output: {},
    createOutput: () => ({}),
    seed: 0,
    frameMs: 10,
    readInput: () => 0,
    idleInput: 0,
  });
  s.pump(1);
  s.pump(61);
  eq([s.verify().divergence, s.harness.frame], [0, 6], 'deterministic so far');
  drift = 1;
  const bad = s.startVerify().step(Infinity);
  eq([bad.divergence, bad.frames], [4, 4], 'reported at frame 4, and checking stops there');
}

// ---- 0.6.0: compact logs and tapeless snapshots ----
{
  const inputs = new InputLog();
  const values = [
    0,
    7,
    -3,
    { held: 5 },
    { held: 1, edges: [{ button: 1, down: true }] },
    2.5,
    -0,
    'x',
    { held: 2, extra: 1 },
    { held: 2 ** 40 },
  ];
  for (const v of values) inputs.push(v);
  eq(inputs.toArray(), values, 'every value reads back equal');
  ok(Object.is(inputs.at(6), -0), '-0 survives');
  const copy = inputs.at(4);
  copy.edges[0].down = false;
  eq(inputs.at(4), values[4], 'reads are copies');
  eq([inputs.at(-1), inputs.at(values.length)], [undefined, undefined]);
  const big = new InputLog();
  for (let i = 0; i < 100000; i++) big.push({ held: i & 255 });
  ok(big.byteLength < 100000 * 8, 'plain frames take 5 bytes (plus growth headroom)');
  const hashes = new HashLog();
  hashes.push('0123456789abcdef');
  hashes.push('ffffffff00000000');
  hashes.push('not-a-hash');
  eq(
    [hashes.at(0), hashes.at(1), hashes.at(2), hashes.at(3), hashes.length],
    ['0123456789abcdef', 'ffffffff00000000', 'not-a-hash', undefined, 3],
  );

  const game = {
    init: (seed) => ({ n: seed }),
    step: (st, i) => ((st.n += i.held), []),
    present() {},
    snapshot: (st) => ({ ...st }),
    restore: (d) => ({ ...d }),
  };
  const h = new GameHarness(game, {}, 1);
  for (let i = 0; i < 10; i++) h.advance({ held: i });
  const light = h.snapshot({ tape: false });
  eq([light.inputs, light.tapeStart, light.frame], [[], 10, 10], 'tapeless snapshot');
  const r = GameHarness.restore(game, {}, light);
  eq([r.frame, r.hash(), r.inputAt(9)], [10, h.hash(), undefined]);
  throws(() => r.tape, 'no tape before the snapshot');
  throws(() => r.snapshot(), 'a full snapshot needs the tape');
  r.advance({ held: 1 });
  eq([r.inputAt(10), r.snapshot({ tape: false }).tapeStart], [{ held: 1 }, 11]);
  throws(
    () => GameHarness.restore(game, {}, { ...light, tapeStart: 9 }),
    'inconsistent tape length',
  );
  eq(
    GameHarness.restore(game, {}, h.snapshot()).tape,
    h.tape,
    'full snapshots still carry the tape',
  );
}

// ---- 0.5.0: replay speed and playTape ----
{
  const counter = {
    init: (seed) => ({ n: seed }),
    step: (st, i) => ((st.n += i), st.n === 13 ? ['start'] : st.n >= 40 ? ['end'] : []),
    present(st, _e, out) {
      out.n = st.n;
    },
    snapshot: (st) => ({ ...st }),
    restore: (d) => ({ ...d }),
  };
  const outs = [];
  const s = new ReplaySession({
    game: counter,
    output: { n: -1 },
    createOutput: () => (outs.push({ n: -1 }), outs.at(-1)),
    seed: 10,
    frameMs: 10,
    readInput: () => 1,
    idleInput: 0,
  });
  s.pump(0);
  for (let t = 100; s.harness.frame < 60; t += 100) s.pump(t);
  throws(() => (s.replaySpeed = 0));
  throws(() => (s.replaySpeed = 9));
  // A loaded tape plays from its seed in a fresh output, at 4x speed.
  s.replaySpeed = 4;
  let ended = null;
  s.onReplayEnd = (r) => (ended = r);
  const tape = { seed: 100, inputs: [2, 2, 2, 2, 2] };
  ok(s.playTape(tape));
  ok(!s.playTape(tape), 'one replay at a time');
  ok(s.activeHarness !== s.harness && s.activeHarness.frame === 0, 'activeHarness is the replay');
  eq(outs.at(-1).n, 100, 'presented from the seed before the first frame');
  const live = s.harness.frame;
  s.pump(10000);
  eq(s.pump(10010), 4, '4x: four frames per 10 ms frame');
  s.pump(10020);
  eq(
    [ended.frames, ended.compared, ended.matched, outs.at(-1).n],
    [5, 0, 0, 110],
    'tape without hashes',
  );
  eq(s.harness.frame, live, 'the live game did not advance');
  ok(s.activeHarness === s.harness, 'activeHarness is live again');
  // With hashes, frames are compared; a wrong one is counted as a mismatch.
  const good = Array.from({ length: 5 }, (_, i) => stateHash({ n: 100 + 2 * (i + 1) }));
  s.playTape(tape, [...good.slice(0, 4), 'x']);
  s.replaySpeed = 8; // changing speed mid-replay
  s.pump(20000);
  s.pump(20100);
  eq([ended.compared, ended.matched], [5, 4]);
}

// ---- Verification in time slices ----
{
  let clock = 0;
  const counter = {
    init: () => ({ n: 0 }),
    step: (st, i) => ((st.n += i), []),
    present() {},
    snapshot: (st) => ({ ...st }),
    restore: (d) => ({ ...d }),
  };
  const s = new ReplaySession({
    game: counter,
    output: {},
    createOutput: () => ({}),
    seed: 1,
    frameMs: 1,
    readInput: () => 1,
    idleInput: 0,
    now: () => clock++, // every reading costs 1 ms
  });
  s.pump(0);
  s.pump(1000); // the frame clock catches up at most 100 ms per call
  for (let t = 1100; s.harness.frame < 300; t += 100) s.pump(t);
  const job = s.startVerify();
  s.pump(1e6); // frames played after startVerify are not part of the job
  let slices = 0,
    r = null;
  while (!(r = job.step(1))) slices++;
  eq(
    [job.frames, r.frames, r.divergence, slices],
    [300, 300, 0, 4],
    'checks 64 frames per 1 ms slice',
  );
  ok(s.harness.frame > 300);
}

console.log(`PASS replay tools 0.4.0 (${checks} checks)`);
