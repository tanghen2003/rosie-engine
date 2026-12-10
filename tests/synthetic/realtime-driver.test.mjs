// 0.3.0: RealtimeDriver per-frame callback and attach().
import assert from 'node:assert/strict';
import { GameHarness, RealtimeDriver } from '@rosie-engine/core';

const Counter = {
  init: () => ({ n: 0 }),
  step: (s, input) => ((s.n += input), [`+${input}`]),
  present() {},
  snapshot: (s) => ({ ...s }),
  restore: (d) => ({ ...d }),
};
let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);

const h = new GameHarness(Counter, null, 0);
const seen = [];
const d = new RealtimeDriver(
  h,
  10,
  () => 2,
  (events, harness) => seen.push([events, harness.frame, harness.hash()]),
);
eq(d.pump(1000), 0, 'first call only starts the clock');
eq(d.pump(1035), 3);
eq(
  seen.map(([e, f]) => [e, f]),
  [
    [['+2'], 1],
    [['+2'], 2],
    [['+2'], 3],
  ],
  'callback after every frame, in order',
);
eq(seen[2][2], h.hash(), 'callback sees the state after the frame');

// attach: switch to a restored harness; elapsed time is not replayed as a burst.
const restored = GameHarness.restore(Counter, null, h.snapshot());
d.attach(restored);
eq(d.current, restored);
eq(d.pump(5000), 0, 'no burst after attach');
eq(d.pump(5012), 1);
eq([restored.frame, restored.state.n, h.frame], [4, 8, 3], 'only the attached harness advances');

// Without a callback it behaves as before.
const plain = new RealtimeDriver(new GameHarness(Counter, null, 0), 10, () => 1);
plain.pump(0.5);
eq(plain.pump(30.5), 3);

console.log(`PASS realtime driver 0.3.0 (${checks} checks)`);
