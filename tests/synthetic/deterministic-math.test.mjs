// 0.12.0: math that gives the same result in every JavaScript engine, and the lint rules.
import assert from 'node:assert/strict';
import {
  ANGLE_UNITS,
  FIXED_ONE,
  fixedSin,
  fixedCos,
  fixedAtan2,
  fixedVector,
  isqrt,
  wrapAngle,
  stateHash,
} from '@rosie-engine/core';
import { DETERMINISM_RULES, APPROXIMATED_MATH } from '@rosie-engine/core/lint';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);

eq([ANGLE_UNITS, FIXED_ONE], [4096, 65536]);

// The tables are built with + - * / only, so these hashes are the same in every engine. If
// they change, the tables changed and recorded tapes that use them would diverge.
const sins = Array.from({ length: ANGLE_UNITS }, (_, a) => fixedSin(a));
eq(stateHash(sins), 'e6c0f78090537167', 'sin table');
const atans = [];
for (let y = -40; y <= 40; y += 3) for (let x = -40; x <= 40; x += 3) atans.push(fixedAtan2(y, x));
eq(stateHash(atans), 'de76fe34780a35f6', 'atan2 samples');

// Accuracy against this engine's Math.sin: within one fixed-point unit.
let worst = 0;
for (let a = 0; a < ANGLE_UNITS; a++)
  worst = Math.max(
    worst,
    Math.abs(fixedSin(a) - Math.sin((a / ANGLE_UNITS) * 2 * Math.PI) * FIXED_ONE),
  );
ok(worst <= 1, `sin within 1 unit (worst ${worst})`);

// Exact values and symmetry.
eq([fixedSin(0), fixedSin(1024), fixedSin(2048), fixedSin(3072)], [0, 65536, 0, -65536]);
eq([fixedCos(0), fixedCos(1024), fixedCos(2048)], [65536, 0, -65536]);
for (let a = 0; a < ANGLE_UNITS; a += 7) {
  assert.equal(fixedSin(-a), -fixedSin(a) || 0);
  assert.ok(!Object.is(fixedSin(a), -0) && !Object.is(fixedCos(a), -0), 'never -0');
  assert.equal(fixedSin(a + ANGLE_UNITS * 3), fixedSin(a));
  assert.equal(fixedCos(a), fixedSin(a + 1024));
}
checks++;
eq([wrapAngle(-1), wrapAngle(4096), wrapAngle(5000)], [4095, 0, 904]);

// atan2: the eight directions exactly, and a round trip through sin/cos within one unit.
eq(
  [
    [0, 1],
    [1, 1],
    [1, 0],
    [1, -1],
    [0, -1],
    [-1, -1],
    [-1, 0],
    [-1, 1],
  ].map(([y, x]) => fixedAtan2(y, x)),
  [0, 512, 1024, 1536, 2048, 2560, 3072, 3584],
);
eq(fixedAtan2(0, 0), 0);
let worstAngle = 0;
for (let a = 0; a < ANGLE_UNITS; a += 3) {
  const back = fixedAtan2(fixedSin(a), fixedCos(a));
  const d = Math.min(
    (back - a + ANGLE_UNITS) % ANGLE_UNITS,
    (a - back + ANGLE_UNITS) % ANGLE_UNITS,
  );
  worstAngle = Math.max(worstAngle, d);
}
ok(worstAngle <= 1, `atan2 round trip within 1 unit (worst ${worstAngle})`);
eq(fixedAtan2(-2147483648, 2147483648), 3584, 'large inputs');

// isqrt: exact floor of the square root.
for (let n = 0; n < 20000; n++) {
  const r = isqrt(n);
  assert.ok(r * r <= n && (r + 1) * (r + 1) > n, `isqrt(${n})`);
}
checks++;
eq([isqrt(2 ** 52), isqrt(Number.MAX_SAFE_INTEGER)], [67108864, 94906265]);

// fixedVector.
eq(fixedVector(0, 100), [100, 0]);
eq(fixedVector(1024, 100), [0, 100]);
eq(fixedVector(512, 100), [71, 71]);
ok(
  fixedVector(2048, 1).every((v) => !Object.is(v, -0)),
  'no -0 in vectors',
);

for (const bad of [
  () => fixedSin(0.5),
  () => fixedAtan2(1, 0.5),
  () => isqrt(-1),
  () => isqrt(1.5),
  () => fixedAtan2(2 ** 32, 0),
])
  assert.throws(bad, RangeError);
checks++;

// The lint rules are plain data for ESLint flat config.
eq(Object.keys(DETERMINISM_RULES).sort(), [
  'no-restricted-globals',
  'no-restricted-properties',
  'no-restricted-syntax',
]);
const props = DETERMINISM_RULES['no-restricted-properties'].slice(1).map((r) => r.property);
eq(props.includes('random') && APPROXIMATED_MATH.every((p) => props.includes(p)), true);
eq(
  ['floor', 'sqrt', 'imul', 'abs'].some((p) => props.includes(p)),
  false,
  'exact functions stay allowed',
);
eq(JSON.parse(JSON.stringify(DETERMINISM_RULES)), DETERMINISM_RULES);

console.log(`PASS deterministic math (${checks} checks)`);
