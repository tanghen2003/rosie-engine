// Synthetic tests for OAM building, animation helpers and audio arbitration.
// All sprites, ids, priorities and timings are made up for the test.
import assert from 'node:assert/strict';
import { buildOam, OAM_FLIP_X, OAM_BEHIND_BACKGROUND } from '@rosie-engine/nes';
import { advanceAnimation, blinkVisibility, meterSegments } from '@rosie-engine/core';
import { SoundArbiter, channelGainSchedule, ownershipSeconds } from '@rosie-engine/core';
import { resolveLoop, loopResumeOffset, PlaybackPosition } from '@rosie-engine/core';

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};
const part = (tile, dx = 0, dy = 0, attr = 0) => ({ tile, attr, dx, dy });

// buildOam ------------------------------------------------------------------
{
  const objects = [
    { slot: 0, x: 10, y: 20, flip: false, parts: [part(1), part(2, 8, 0, 1)] },
    {
      slot: 3,
      x: 100,
      y: 250,
      flip: true,
      parts: [part(5, 0, 10), part(6, 8, 0, 128)],
      behind: true,
    },
  ];
  const hud = [{ x: 0, y: 0, tile: 99, attr: 0, slot: -1 }];
  const fwd = buildOam(objects, hud, { slots: 4, reverse: false });
  eq(
    fwd.map((e) => [e.slot, e.tile, e.x, e.y, e.attr]),
    [
      [0, 1, 10, 20, 0],
      [0, 2, 18, 20, 1],
      [3, 5, 92, (250 + 10) & 255, OAM_FLIP_X | OAM_BEHIND_BACKGROUND],
      [3, 6, 84, 250, (128 ^ OAM_FLIP_X) | OAM_BEHIND_BACKGROUND],
      [-1, 99, 0, 0, 0],
    ],
    'forward: slot order, overlay last, flip mirrors offsets, y wraps',
  );
  const rev = buildOam(objects, hud, { slots: 4, reverse: true });
  eq(
    rev.map((e) => e.tile),
    [99, 5, 6, 1, 2],
    'reverse: overlay first, slots last to first',
  );

  // Off-screen x is skipped per part.
  const edge = buildOam(
    [{ slot: 1, x: 250, y: 0, flip: false, parts: [part(1), part(2, 8)] }],
    [],
    {
      slots: 2,
      reverse: false,
    },
  );
  eq(
    edge.map((e) => e.tile),
    [1],
  );
  const leftEdge = buildOam(
    [{ slot: 1, x: 4, y: 0, flip: true, parts: [part(1), part(2, 0)] }],
    [],
    {
      slots: 2,
      reverse: false,
    },
  );
  eq(leftEdge, [], 'flipped part at x 4 - 8 is off screen');

  // Capacity: rotation decides which slot loses sprites.
  const many = (slot) => ({
    slot,
    x: 0,
    y: 0,
    flip: false,
    parts: Array.from({ length: 3 }, (_, i) => part(slot * 10 + i)),
  });
  const crowd = [many(0), many(1)];
  eq(
    buildOam(crowd, [], { slots: 2, reverse: false, capacity: 4 }).map((e) => e.tile),
    [0, 1, 2, 10],
  );
  eq(
    buildOam(crowd, [], { slots: 2, reverse: true, capacity: 4 }).map((e) => e.tile),
    [10, 11, 12, 0],
  );
  eq(
    buildOam(crowd, [{ x: 0, y: 0, tile: 7, attr: 0, slot: -1 }], {
      slots: 2,
      reverse: false,
      capacity: 6,
    }).length,
    6,
    'overlay counts toward capacity',
  );

  // visit() is called once per drawn object and supplies the parts.
  let visits = 0;
  const visited = buildOam(
    [{ slot: 0, x: 0, y: 0, flip: false, parts: [part(1)], visit: () => (visits++, [part(42)]) }],
    [],
    { slots: 1, reverse: false },
  );
  eq([visits, visited[0].tile], [1, 42]);
  // Objects beyond the capacity are not visited.
  visits = 0;
  buildOam(
    [many(0), { slot: 1, x: 0, y: 0, flip: false, parts: [], visit: () => (visits++, []) }],
    [],
    { slots: 2, reverse: false, capacity: 3 },
  );
  eq(visits, 0);
  assert.throws(
    () => buildOam([{ ...many(0), slot: 5 }], [], { slots: 2, reverse: false }),
    RangeError,
  );
  assert.throws(() => buildOam([many(0), many(0)], [], { slots: 2, reverse: false }), /duplicate/);
  checks += 2;
  eq(buildOam([], [], { slots: 1, reverse: false }), []);
  const full = buildOam(
    Array.from({ length: 32 }, (_, s) => many(s)),
    [],
    { slots: 32, reverse: false },
  );
  eq(full.length, 64, 'default capacity is 64');
}

// Animation helpers -----------------------------------------------------------
{
  let s = { frame: 0, timer: 0 };
  const shown = [];
  for (let i = 0; i < 7; i++) {
    const n = advanceAnimation(s.frame, s.timer, 2, 3);
    shown.push(n.shown);
    s = n;
  }
  eq(shown, [0, 0, 1, 1, 2, 2, 0], 'draw before advance, wraps');
  eq(blinkVisibility(0, 2), { countdown: 0, visible: true });
  eq(blinkVisibility(5, 2), { countdown: 4, visible: false });
  eq(blinkVisibility(5, 1), { countdown: 4, visible: true });
  eq(blinkVisibility(0, 2, true), { countdown: 0, visible: false });
  eq(blinkVisibility(3, 4, false, 4), { countdown: 2, visible: false }, 'custom mask');
  eq(meterSegments(10, 4, 4), [4, 4, 2, 0]);
  eq(meterSegments(99, 3, 4), [4, 4, 4], 'clamped high');
  eq(meterSegments(-3, 2, 4), [0, 0], 'clamped low');
  eq(meterSegments(5.9, 2, 4), [4, 1], 'truncated');
}

// SoundArbiter -----------------------------------------------------------------
{
  const a = new SoundArbiter();
  const req = (id, priority, mask = 0, duration = 1) => ({ id, priority, mask, duration });
  const first = a.request(req('a', 5, 0b0010, 2), 10);
  eq([first.accepted, first.replaced, first.voice.end], [true, null, 12]);
  eq(a.request(req('b', 4), 11).accepted, false, 'lower priority refused');
  eq(a.active.id, 'a');
  const same = a.request(req('c', 5, 0b0100), 11);
  eq([same.accepted, same.replaced.id, a.active.id], [true, 'a', 'c'], 'equal priority replaces');
  eq(a.ownedChannels(11.5), 0b0100);
  eq(a.ownedChannels(12), 0, 'ownership ends at end time');
  eq(a.refresh(11.9), null);
  eq(a.refresh(12).id, 'c', 'refresh ends expired voice');
  eq(a.active, null);
  a.request(req('d', 9), 20);
  eq(a.request(req('e', 0), 21).accepted, true, 'expired voice does not block');
  eq(a.stop('x'), null, 'stop only a matching id');
  eq(a.stop('e').id, 'e');
  eq(a.stop(), null);

  eq(channelGainSchedule(0b0101, 5, 1, 4, 0.5), [
    [
      { time: 1, gain: 0 },
      { time: 5, gain: 0.5 },
    ],
    [{ time: 1, gain: 0.5 }],
    [
      { time: 1, gain: 0 },
      { time: 5, gain: 0.5 },
    ],
    [{ time: 1, gain: 0.5 }],
  ]);
  eq(
    channelGainSchedule(0b1, 1, 1, 1, 0.7),
    [[{ time: 1, gain: 0.7 }]],
    'expired mask owns nothing',
  );
  eq(ownershipSeconds(50, 1.0), 1);
  eq(ownershipSeconds(50, 1.009), 1, 'rounded to whole frames');
  eq(ownershipSeconds(50, 9, 25), 0.5, 'explicit frames win');
}

// MusicLoop --------------------------------------------------------------------
{
  eq(resolveLoop({ start: 1, end: 3 }, 4), { start: 1, end: 3 });
  eq(resolveLoop({ start: 1, end: 5 }, 4), { start: 0, end: 4 }, 'end past duration');
  eq(resolveLoop({ start: 2, end: 2 }, 4), { start: 0, end: 4 }, 'empty loop');
  eq(resolveLoop(undefined, 4), { start: 0, end: 4 });
  const loop = { start: 1, end: 3 };
  eq(
    [0, 2.5, 3, 4.5, 7].map((p) => loopResumeOffset(p, loop)),
    [0, 2.5, 1, 2.5, 1],
  );

  const pos = new PlaybackPosition();
  eq([pos.playing, pos.current(5)], [false, 0]);
  pos.start(10);
  eq([pos.playing, pos.current(12)], [true, 2]);
  eq(pos.pause(13), 3);
  eq(pos.current(100), 3, 'paused position is frozen');
  pos.start(20);
  eq(pos.pause(21.5), 4.5, 'resume accumulates');
  eq(pos.pause(30), 4.5, 'pausing twice adds nothing');
  pos.start(40, 1);
  eq(pos.current(41), 2, 'explicit offset');
  pos.reset();
  eq([pos.playing, pos.current(50)], [false, 0]);
}

console.log(`PASS OAM, animation and audio modules (${checks} checks)`);
