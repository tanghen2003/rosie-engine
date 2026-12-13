// 0.11.0: package entry points and dependencies.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as core from '@rosie-engine/core';
import * as retro from '@rosie-engine/core/retro';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);

// core/retro holds the retro-behaviour helpers; the main entry re-exports the same objects.
const names = Object.keys(retro).sort();
eq(names.length > 0, true);
for (const n of names) assert.equal(core[n], retro[n], `${n} is the same object in both entries`);
checks++;
eq(
  ['CycleBudget', 'FrameScheduler', 'SoundArbiter', 'followAxis', 'lookupMaskedTile'].every(
    (n) => n in retro,
  ),
  true,
);
// The general entry points are not in core/retro.
eq(
  ['GameHarness', 'ObjectTable', 'buttonSet', 'stateHash'].some((n) => n in retro),
  false,
);

// web depends on core only: no nes import in its package or its built code.
const root = new URL('../../packages/web/', import.meta.url);
const pkg = JSON.parse(fs.readFileSync(new URL('package.json', root), 'utf8'));
eq(Object.keys(pkg.dependencies), ['@rosie-engine/core']);
for (const f of fs.readdirSync(new URL('dist/', root)).filter((f) => f.endsWith('.js')))
  assert.ok(!fs.readFileSync(new URL(`dist/${f}`, root), 'utf8').includes('@rosie-engine/nes'), f);
checks++;

// poly (experimental 3D) depends on core only: no other package in its built code.
const poly = new URL('../../packages/poly/', import.meta.url);
eq(Object.keys(JSON.parse(fs.readFileSync(new URL('package.json', poly), 'utf8')).dependencies), [
  '@rosie-engine/core',
]);
for (const f of fs.readdirSync(new URL('dist/', poly)).filter((f) => f.endsWith('.js')))
  assert.ok(
    !/@rosie-engine\/(nes|snes|render2d|web)/.test(
      fs.readFileSync(new URL(`dist/${f}`, poly), 'utf8'),
    ),
    f,
  );
checks++;

console.log(`PASS entry points (${checks} checks)`);
