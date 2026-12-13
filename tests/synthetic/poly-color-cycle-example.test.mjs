// examples/poly-color-cycle.mjs runs and passes its own checks: color cycling through a
// shared color table draws the same pixels on the direct path and through PolyConsole.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../examples/poly-color-cycle.mjs', import.meta.url));
const out = execFileSync(process.execPath, [script], { encoding: 'utf8' });
assert.match(out, /^20 frames, the same pixels on both paths/);
assert.equal(out.trim().split('\n')[1].trim().split(' ').length, 4, 'four phases');
console.log('PASS poly-color-cycle-example (2 checks)');
