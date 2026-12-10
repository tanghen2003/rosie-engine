// A snapshot saved by engine 0.9.1 (before snapshot versions) restores and continues
// exactly as the original run did.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GameHarness, stateHash } from '@rosie-engine/core';
import { NesConsole } from '@rosie-engine/nes';
import { LumenSpire, prepareConsole, SYSTEM_PALETTE } from '../dist/index.js';

const fixture = JSON.parse(
  fs.readFileSync(new URL('fixtures/snapshot-0.9.1.json', import.meta.url), 'utf8'),
);
let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);

// The same inputs that produced the fixture (frames 240..359).
const inputAt = (i) =>
  i === 5
    ? { held: 8, edges: [{ button: 8, down: true }] }
    : {
        held: (i % 40 < 20 ? 128 : 64) | (i % 31 < 6 ? 1 : 0),
        edges: i % 31 === 0 ? [{ button: 1, down: true }] : [],
      };

eq(fixture.snapshot.version, undefined, 'the fixture has no version field');
const c = new NesConsole(SYSTEM_PALETTE, 'four');
prepareConsole(c);
const h = GameHarness.restore(LumenSpire, c, fixture.snapshot);
eq(h.frame, 240);
for (let i = 240; i < 360; i++) h.advance(inputAt(i));
eq(
  { state: stateHash(LumenSpire.snapshot(h.state)), output: stateHash(c.snapshot().ppu) },
  fixture.after120,
  'continues exactly as the original run',
);
// Saved again, it gets the current version and still restores.
const again = h.snapshot();
eq(again.version, 1);
eq(GameHarness.restore(LumenSpire, new NesConsole(SYSTEM_PALETTE, 'four'), again).hash(), h.hash());

console.log(`PASS snapshot compatibility (${checks} checks)`);
