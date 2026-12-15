// Era Rift's rules on synthetic states: walking into the room's sides, landing on blocks,
// jump heights, the foe's touch, the rift's ends, and that the rift never changes play.
import assert from 'node:assert/strict';
import { FOE, RIFT, W } from '../src/content/room.mjs';
import { SUB, foeAt, grounded, initState, step } from '../src/sim/rules.mjs';
import { PAD } from '../src/sim/pad.mjs';

let checks = 0;
const check = (a, b, what) => (assert.deepEqual(a, b, what), checks++);
const hold = (...names) => ({ held: PAD.mask(names) });
const press = (name, ...also) => ({
  held: PAD.mask([name, ...also]),
  edges: [{ button: PAD.bit(name), down: true }],
});
const run = (s, n, input = hold()) => {
  for (let k = 0; k < n; k++) step(s, input);
  return s;
};

// Standing still stays still, on the floor's top row.
{
  const s = run(initState(), 60);
  check([s.x, s.y, grounded(s)], [48 * SUB, 192 * SUB, true], 'stands');
}
// The room's sides stop the player with the hit box inside.
{
  const left = run({ ...initState(), hurt: 40 }, 1);
  for (let k = 0; k < 200; k++) step(Object.assign(left, { hurt: 40 }), hold('Left'));
  check(left.x >> 8, 5, 'left side');
  const right = initState();
  for (let k = 0; k < 250; k++) step(Object.assign(right, { hurt: 40 }), hold('Right'));
  check(right.x >> 8, W - 5, 'right side');
}
// A full jump clears three blocks but not four; a tapped one is lower; a jump from under
// the low ledge bumps its head.
{
  const top = (s, input) => {
    step(s, press('Jump'));
    let y = s.y;
    for (let k = 0; k < 60; k++) (step(s, input), (y = Math.min(y, s.y)));
    return 192 - (y >> 8);
  };
  const full = top({ ...initState(), x: 90 * SUB }, hold('Jump')),
    tap = top({ ...initState(), x: 90 * SUB }, hold());
  assert.ok(full > 48 && full < 64, `full jump ${full}`);
  assert.ok(tap < full - 16, `tapped jump ${tap}`);
  const under = top(initState(), hold('Jump'));
  check(under, 192 - 160 - 22, 'head against the ledge at 144..159');
  checks += 2;
}
// Falling onto a ledge rests on its top row.
{
  const s = run({ ...initState(), x: 40 * SUB, y: 120 * SUB }, 60);
  check([s.y, grounded(s)], [144 * SUB, true], 'on the ledge');
}
// The foe's touch throws the player back once, then leaves them alone for a while.
{
  const s = { ...initState(), y: 80 * SUB };
  s.x = (foeAt({ ...s, t: 1 }).x - FOE.radius) * SUB;
  check(step(s, hold()), [{ type: 'hurt' }], 'hurt');
  assert.ok(s.vx < 0 && s.vy < 0, 'thrown away from the foe');
  check(step(s, hold()), [], 'not again at once');
}
// The rift stops at its ends, and the room plays the same wherever it is.
{
  check(run(initState(), 400, hold('RiftLeft')).rift, RIFT.min, 'left end');
  check(run(initState(), 400, hold('RiftRight')).rift, RIFT.max, 'right end');
  const a = initState(),
    b = initState();
  for (let f = 0; f < 600; f++) {
    const play = f % 50 === 0 ? press('Jump', 'Right') : hold(f % 200 < 120 ? 'Right' : 'Left');
    step(a, play);
    step(b, { ...play, held: play.held | PAD.bit(f % 90 < 45 ? 'RiftLeft' : 'RiftRight') });
    assert.deepEqual({ ...a, rift: 0 }, { ...b, rift: 0 }, `frame ${f}`);
  }
  checks++;
}
// The Mix button switches the picture on and off and nothing else.
{
  const s = initState();
  step(s, press('Mix'));
  check(s, { ...run(initState(), 1), mixed: true }, 'mixed');
  step(s, press('Mix'));
  check(s.mixed, false, 'and back');
}
console.log(`PASS era-rift rules: ${checks} checks`);
