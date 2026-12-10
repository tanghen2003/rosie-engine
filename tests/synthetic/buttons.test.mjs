// 0.9.1: reading input by button name.
import assert from 'node:assert/strict';
import { buttonSet, InputMapper } from '@rosie-engine/core';
import { NES_PAD, NES_BUTTON } from '@rosie-engine/nes';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const throws = (f, m) => (assert.throws(f, RangeError, m), checks++);

const pad = buttonSet({ A: 1, B: 2, Left: 64, Right: 128 });
eq(pad.names, ['A', 'B', 'Left', 'Right']);
eq([pad.bit('Left'), pad.mask(['A', 'Right'])], [64, 129]);
eq(pad.namesOf(0b11000001), ['A', 'Left', 'Right']);

// held / pressed / released, a tap inside one frame counts as both.
const frame = {
  held: 128,
  edges: [
    { button: 128, down: true },
    { button: 1, down: true },
    { button: 1, down: false },
  ],
};
eq([pad.held(frame, 'Right'), pad.held(frame, 'A'), pad.held(frame, 'Left')], [true, false, false]);
eq(
  [pad.pressed(frame, 'A'), pad.released(frame, 'A'), pad.pressed(frame, 'B')],
  [true, true, false],
);
eq([pad.anyHeld(frame, ['A', 'Right']), pad.anyHeld(frame, ['A', 'B'])], [true, false]);
eq([pad.anyPressed(frame, ['B', 'A']), pad.anyPressed(frame, ['B', 'Left'])], [true, false]);

// axis: -1, 0, 1; both held cancel.
eq(
  [
    pad.axis(64, 'Left', 'Right'),
    pad.axis(128, 'Left', 'Right'),
    pad.axis(192, 'Left', 'Right'),
    pad.axis(0, 'Left', 'Right'),
  ],
  [-1, 1, 0, 0],
);

// A plain number is a held mask without edges.
eq([pad.held(2, 'B'), pad.pressed(2, 'B')], [true, false]);

// Matches the bit arithmetic it replaces, for every held mask.
for (let m = 0; m < 256; m++) {
  assert.equal(NES_PAD.held({ held: m }, 'Right'), (m & NES_BUTTON.Right) !== 0);
  assert.equal(NES_PAD.axis(m, 'Left', 'Right'), (m & 128 ? 1 : 0) - (m & 64 ? 1 : 0));
}
checks++;
eq(NES_PAD.names, ['A', 'B', 'Select', 'Start', 'Up', 'Down', 'Left', 'Right']);

// Bindings by name feed InputMapper unchanged.
const map = new InputMapper(NES_PAD.bindings({ ArrowLeft: 'Left', KeyX: 'A' }));
map.press('KeyX');
map.release('KeyX');
map.press('ArrowLeft');
const sampled = map.sampleFrame();
eq(
  [NES_PAD.held(sampled, 'Left'), NES_PAD.pressed(sampled, 'A'), NES_PAD.held(sampled, 'A')],
  [true, true, false],
);

throws(() => pad.held(0, 'Start'));
throws(() => buttonSet({ A: 3 }));
throws(() => buttonSet({ A: 1, B: 1 }));
throws(() => NES_PAD.bindings({ KeyQ: 'C' }));

console.log(`PASS buttons (${checks} checks)`);
