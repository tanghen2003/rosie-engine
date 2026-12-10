// Optimizations must not change output: compares render/decode hashes against
// hashes recorded from the pre-optimization code (tests/golden/hashes.json).
import assert from 'node:assert/strict';
import { captureHashes, readGolden } from '../golden/capture.mjs';

const expected = readGolden();
const actual = captureHashes();
const names = Object.keys(expected);
assert.equal(names.length, Object.keys(actual).length);
for (const name of names) assert.equal(actual[name], expected[name], name);
console.log(`PASS golden output (${names.length} hashes)`);
