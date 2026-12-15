// The record stays true to the run when something goes wrong: an exception in `step` or
// `present`, inputs with a game's own fields in a tape file, and snapshots that share
// objects with the live state.
import assert from 'node:assert/strict';
import {
  GameHarness,
  RealtimeDriver,
  ReplaySession,
  RollbackSession,
  decodeTape,
  encodeTape,
  firstDivergence,
  replayHashes,
} from '@rosie-engine/core';
import { runFrameLoop } from '@rosie-engine/web';

const FRAME = 10;
// `faults.step` / `faults.present` make the next call throw once, halfway through its work.
function faultyGame(faults = {}) {
  const fail = (where) => {
    if (!faults[where]) return;
    faults[where] = false;
    throw new Error(`${where} failed`);
  };
  return {
    init: () => ({ x: 0, t: 0 }),
    step(s, input) {
      s.t++;
      fail('step');
      s.x += input;
      return s.t === 3 ? ['start'] : s.t === 8 ? ['end'] : [];
    },
    present() {
      fail('present');
    },
    snapshot: (s) => ({ ...s }),
    restore: (d) => ({ ...d }),
  };
}
function sessionOf(game, more = {}) {
  let k = 0;
  return new ReplaySession({
    game,
    output: {},
    createOutput: () => ({}),
    seed: 1,
    frameMs: FRAME,
    readInput: () => k++ % 3,
    idleInput: 0,
    isRunStart: (e) => e.includes('start'),
    isRunEnd: (e) => e.includes('end'),
    ...more,
  });
}
// Runs a session through the browser frame loop, which carries on after an exception.
function inFrameLoop(session) {
  let next;
  let t = 1000;
  const errors = [];
  runFrameLoop(
    (now) => session.pump(now),
    (cb) => void (next = cb),
    (e) => errors.push(e.message),
  );
  next(t);
  return { errors, run: (n) => Array.from({ length: n }, () => next((t += FRAME))) };
}
function assertTrueRecord(session, game) {
  const { frame, tape } = session.harness;
  assert.equal(tape.inputs.length, frame);
  assert.equal(session.hashCount, frame);
  assert.equal(session.verify().divergence, 0);
  assert.equal(sessionOf(game).loadState(JSON.parse(JSON.stringify(session.saveState()))), true);
}

// ---- an exception in step stops the run; rewinding or loading continues it ----
{
  const faults = {};
  const game = faultyGame(faults);
  const session = sessionOf(game, { rewind: { every: 2, keep: 10 } });
  const loop = inFrameLoop(session);
  loop.run(5);
  const saved = session.saveState();
  assert.equal(session.harness.failure, null);
  faults.step = true;
  loop.run(4);
  assert.deepEqual(loop.errors, ['step failed'], 'reported once, not on every frame');
  const { failure } = session.harness;
  assert.equal(failure.frame, 6);
  assert.equal(failure.input, 2);
  assert.equal(failure.error.message, 'step failed');
  assert.equal(session.harness.frame, 5);
  assert.equal(session.harness.tape.inputs.length, 5);
  assert.equal(session.hashCount, 5);
  assert.equal(session.verify().divergence, 0);
  // The state may be half changed, so it is neither continued nor saved.
  assert.throws(() => session.harness.advance(1), /step failed at frame 6/);
  assert.throws(() => session.saveState(), /step failed at frame 6/);
  assert.equal(session.harness.tape.inputs.length, 5);

  assert.equal(session.rewind(1), 1);
  assert.equal(session.harness.failure, null);
  loop.run(7); // the first pump after a rewind only restarts the clock
  assert.equal(session.harness.frame, 10);
  assertTrueRecord(session, game);

  faults.step = true;
  loop.run(1);
  assert.ok(session.harness.failure);
  session.loadState(saved);
  assert.equal(session.harness.failure, null);
  loop.run(4);
  assert.equal(session.harness.frame, 8);
  assertTrueRecord(session, game);
}

// ---- an exception in present loses no frame, hash or event ----
for (const failAt of [3, 6, 8]) {
  const faults = {};
  const game = faultyGame(faults);
  const session = sessionOf(game);
  const loop = inFrameLoop(session);
  loop.run(failAt - 1);
  faults.present = true;
  loop.run(12 - failAt + 1);
  assert.deepEqual(loop.errors, ['present failed']);
  assert.equal(session.harness.failure, null);
  assert.equal(session.harness.frame, 12);
  assertTrueRecord(session, game);
  assert.equal(session.canWatch, true, `the run's start and end are seen (frame ${failAt})`);
}

// ---- an exception while rewind re-simulates ----
for (const where of ['step', 'present']) {
  const faults = {};
  const game = faultyGame(faults);
  const session = sessionOf(game, { rewind: { every: 5, keep: 10 } });
  const loop = inFrameLoop(session);
  loop.run(9);
  const job = session.startVerify();
  faults[where] = true;
  assert.throws(() => session.rewind(1), new RegExp(`${where} failed`));
  assert.equal(session.hashCount, session.harness.frame);
  assert.equal(job.step(Infinity).divergence, 0);
  if (where === 'step') session.rewind(1);
  loop.run(4);
  assertTrueRecord(session, game);
}

// ---- an exception in a replay ends the replay, and live play goes on ----
{
  const faults = {};
  const game = faultyGame(faults);
  const session = sessionOf(game);
  const loop = inFrameLoop(session);
  loop.run(10);
  let ended = 0;
  session.onReplayEnd = () => ended++;
  assert.equal(session.startReplay(), true);
  loop.run(2);
  faults.step = true;
  loop.run(1);
  assert.equal(ended, 1);
  assert.equal(session.replaying, null);
  loop.run(4);
  assert.ok(session.harness.frame > 10);
  assertTrueRecord(session, game);
}

// ---- a bare driver: time spent failed is not played back as a burst ----
{
  const faults = {};
  const harness = new GameHarness(faultyGame(faults), {}, 1);
  const driver = new RealtimeDriver(harness, FRAME, () => 1);
  let t = 1000;
  driver.pump(t);
  driver.pump((t += FRAME));
  const good = harness.snapshot();
  faults.step = true;
  assert.throws(() => driver.pump((t += FRAME)), /step failed/);
  for (let i = 0; i < 20; i++) assert.equal(driver.pump((t += FRAME)), 0);
  harness.rewindTo(good);
  assert.equal(driver.pump((t += FRAME)), 1);
}

// ---- rollback: a wrong prediction may make step throw; the real input repairs it ----
for (const where of ['step', 'present']) {
  let presentFault = false;
  const game = {
    init: () => ({ n: 0, log: [] }),
    step(s, inputs) {
      s.n++;
      if (where === 'step' && inputs[1] === 7 && s.n === 3) throw new Error('step failed');
      s.log.push([...inputs]);
      return [];
    },
    present() {
      if (!presentFault) return;
      presentFault = false;
      throw new Error('present failed');
    },
    snapshot: (s) => ({ ...s }),
    restore: (d) => ({ ...d }),
  };
  const session = new RollbackSession({
    game,
    output: {},
    start: 1,
    players: 2,
    local: 0,
    idleInput: 0,
    inputDelay: 0,
    send() {},
  });
  const remote = (start, inputs) => session.receive({ from: 1, start, inputs, acks: [0, 0] });
  remote(1, [7]);
  session.tick(1);
  session.tick(2);
  presentFault = where === 'present';
  assert.throws(() => session.tick(3), new RegExp(`${where} failed`));
  remote(2, [5, 5, 5, 5]);
  while (session.frame < 5) session.tick(3);
  const { tape } = session.harness;
  assert.deepEqual(
    tape.inputs.map((i) => i[1]),
    [7, 5, 5, 5, 5],
  );
  assert.equal(replayHashes(game, tape).at(-1), session.harness.hash());
}

// ---- a tape file keeps a game's own input fields ----
{
  const game = {
    init: () => ({ x: 0 }),
    step(s, input) {
      s.x += (input.mouseX ?? 0) + (input.edges?.[0]?.at ?? 0);
      return [];
    },
    present() {},
    snapshot: (s) => ({ ...s }),
  };
  const edge = { button: 1, down: true };
  for (const inputs of [
    [1, 2, 2, 3].map((mouseX) => ({ held: 0, mouseX })),
    [{ held: 1 }, { held: 1, edges: [{ ...edge, at: 4 }] }],
  ]) {
    const harness = new GameHarness(game, {}, 1);
    const live = inputs.map((input) => (harness.advance(input), harness.hash()));
    const file = encodeTape(harness.tape);
    assert.equal(file.version, 3);
    const tape = decodeTape(JSON.parse(JSON.stringify(file)));
    assert.deepEqual(tape.inputs, inputs);
    assert.equal(firstDivergence(live, replayHashes(game, tape)), 0);
  }
  // Plain FrameInput tapes keep their format; an absent field given as undefined is no field.
  const plain = [{ held: 1, edges: [edge] }, { held: 1 }, { held: 1, mouseX: undefined }];
  assert.deepEqual(encodeTape({ seed: 1, inputs: plain }), {
    format: 'retro-engine-tape',
    version: 2,
    seed: 1,
    frames: [{ h: 1, e: [1, 1] }, [2, 1]],
  });
}

// ---- a snapshot that shares objects with the live state ----
{
  const game = {
    init: () => ({ p: { x: 0 } }),
    step(s, input) {
      s.p.x += input;
      return [];
    },
    present() {},
    snapshot: (s) => ({ ...s }),
    restore: (d) => ({ ...d }),
  };
  const harness = new GameHarness(game, {}, 1);
  harness.advance(1);
  const snapshot = harness.snapshot();
  harness.advance(1);
  assert.deepEqual(snapshot.state, { p: { x: 1 } });

  const session = sessionOf(game, { readInput: () => 1, rewind: { every: 5, keep: 10 } });
  inFrameLoop(session).run(12);
  assert.equal(session.rewind(5), 5);
  assert.equal(session.harness.state.p.x, 7);
  assertTrueRecord(session, game);
}

console.log('PASS replay-safety');
