// 0.10.0: snapshot formats carry a version; old ones still read, newer ones are refused.
import assert from 'node:assert/strict';
import { GameHarness, HARNESS_SNAPSHOT_VERSION, snapshotVersion } from '@rosie-engine/core';
import { NesConsole, CONSOLE_SNAPSHOT_VERSION } from '@rosie-engine/nes';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const refuses = (f, pattern, m) => (
  assert.throws(f, (e) => e instanceof RangeError && pattern.test(e.message), m),
  checks++
);

eq([HARNESS_SNAPSHOT_VERSION, CONSOLE_SNAPSHOT_VERSION], [1, 1]);

// snapshotVersion: missing → 0, current and older accepted, newer refused with a reason.
eq(snapshotVersion({}, 3, 'x'), 0);
eq(snapshotVersion({ version: 2 }, 3, 'x'), 2);
refuses(() => snapshotVersion({ version: 4 }, 3, 'x'), /newer than this engine reads \(3\)/);
refuses(() => snapshotVersion({ version: -1 }, 3, 'x'), /version -1/);
refuses(() => snapshotVersion({ version: '1' }, 3, 'x'), /version 1/);
refuses(() => snapshotVersion(null, 3, 'x'), /x snapshot/);

// Harness snapshots.
const Counter = {
  init: (seed) => ({ n: seed }),
  step: (st, i) => ((st.n += i), []),
  present() {},
  snapshot: (st) => ({ ...st }),
  restore: (d) => ({ ...d }),
};
const h = new GameHarness(Counter, {}, 5);
h.advance(2);
h.advance(3);
const snap = h.snapshot();
eq(snap.version, 1, 'written with the current version');
eq(GameHarness.restore(Counter, {}, snap).hash(), h.hash());
const { version, ...unversioned } = snap;
eq(
  GameHarness.restore(Counter, {}, unversioned).hash(),
  h.hash(),
  'pre-0.10 snapshot (no version)',
);
refuses(
  () => GameHarness.restore(Counter, {}, { ...snap, version: 2 }),
  /harness snapshot version 2 is newer/,
);

// Console snapshots.
const c = new NesConsole(Array(64).fill([0, 0, 0]), 'vertical');
c.ppu.write(0x2000, [1, 2, 3]);
const cs = c.snapshot();
eq(cs.version, 1);
const d = new NesConsole(Array(64).fill([0, 0, 0]), 'vertical');
const { version: _v, ...oldConsole } = cs;
d.restore(oldConsole);
eq(Array.from(d.ppu.vram.slice(0, 3)), [1, 2, 3], 'pre-0.10 console snapshot');
refuses(() => d.restore({ ...cs, version: 9 }), /console snapshot version 9 is newer/);

console.log(`PASS snapshot versions (${checks} checks)`);
