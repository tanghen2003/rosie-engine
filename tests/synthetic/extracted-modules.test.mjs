// Synthetic tests for modules extracted into engine/core and runtime/nes.
// Every value here is made up for the test; no game data is used.
import assert from 'node:assert/strict';
import { FrameScheduler } from '@rosie-engine/core';
import { BoundedEventQueue } from '@rosie-engine/core';
import { clampToSegment, followAxis, fixedPointTravel, transitionStep } from '@rosie-engine/core';
import { lookupMaskedTile, entriesInWindow } from '@rosie-engine/core';
import { NES_NTSC_FRAME_MS, NES_PAL_FRAME_MS, NesFrameClock } from '@rosie-engine/nes';

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};

// FrameScheduler -----------------------------------------------------------
{
  const log = [];
  const hooks = (counts) => ({
    logic: () => (log.push('L'), counts),
    wait: () => log.push('W'),
    publish: (busy) => log.push(busy ? 'B' : 'P'),
  });
  const s = new FrameScheduler(3);
  eq(s.runFrame(hooks(true)), 'logic');
  eq(s.runFrame(hooks(true)), 'logic');
  eq(s.phase, 2, 'two counted frames');
  eq(s.runFrame(hooks(true)), 'extra', 'third counted frame inserts an extra frame');
  eq(s.waiting, true);
  eq(s.phase, 0);
  eq(s.runFrame(hooks(true)), 'wait', 'pending wait runs no logic');
  eq(log.join(''), 'LWP' + 'LWP' + 'LP' + 'WP');
  log.length = 0;
  eq(s.runFrame(hooks(false)), 'logic', 'uncounted frames do not advance the period');
  eq(s.phase, 0);
  eq(s.runFrame(hooks(true), true), 'lag', 'lag publishes busy without logic');
  eq(log.join(''), 'LWP' + 'B');
  s.runFrame(hooks(true));
  s.reset();
  eq([s.phase, s.waiting], [0, false]);
  const never = new FrameScheduler(0);
  for (let i = 0; i < 10; i++) eq(never.runFrame(hooks(true)), 'logic', 'period 0 disables');
  assert.throws(() => new FrameScheduler(-1), RangeError);
  assert.throws(() => new FrameScheduler(1.5), RangeError);
  checks += 2;
}

// BoundedEventQueue --------------------------------------------------------
{
  const q = new BoundedEventQueue({ capacity: 3, order: 'newest-first', deferralWrap: 4 });
  eq([q.push('a'), q.push('b'), q.push('c'), q.push('d')], [true, true, true, false]);
  eq(q.size, 3, 'full queue rejects new events and keeps old ones');
  const out = [];
  eq(
    q.onBoundary(false, (e) => out.push(e)),
    true,
  );
  eq(out, ['c', 'b', 'a'], 'newest-first order');
  eq(q.size, 0);

  q.push('x');
  eq(
    q.onBoundary(true, (e) => out.push(e)),
    false,
    'busy boundary defers',
  );
  eq(
    q.onBoundary(true, (e) => out.push(e)),
    false,
  );
  eq(
    q.onBoundary(true, (e) => out.push(e)),
    false,
  );
  eq(q.deferredBoundaries, 3);
  eq(
    q.onBoundary(true, (e) => out.push(e)),
    true,
    'counter wraps to zero and services',
  );
  eq(out.at(-1), 'x');
  eq(q.deferredBoundaries, 0);

  q.push('y');
  q.onBoundary(true, () => {});
  const resumed = [];
  eq(
    q.resumeDeferred((e) => resumed.push(e)),
    true,
  );
  eq([resumed, q.deferredBoundaries], [['y'], 0]);
  eq(
    q.resumeDeferred(() => {}),
    false,
    'nothing deferred',
  );

  const fifo = new BoundedEventQueue({ capacity: 4 });
  fifo.push(1);
  fifo.push(2);
  const seen = [];
  fifo.flush((e) => seen.push(e));
  eq(seen, [1, 2], 'oldest-first is the default');
  const noWrap = new BoundedEventQueue({ capacity: 1 });
  for (let i = 0; i < 300; i++)
    eq(
      noWrap.onBoundary(true, () => {}),
      false,
    );
  eq(noWrap.deferredBoundaries, 300, 'wrap 0 never wraps');
  noWrap.push(1);
  noWrap.clear();
  eq([noWrap.size, noWrap.deferredBoundaries], [0, 0]);
  assert.throws(() => new BoundedEventQueue({ capacity: 0 }), RangeError);
  checks++;
}

// ScrollCamera -------------------------------------------------------------
{
  const seg = { first: 1, last: 3 };
  const opt = { screenSize: 100, pivot: 50 };
  eq(clampToSegment(50, seg, 100), 100);
  eq(clampToSegment(400, seg, 100), 300);
  eq(followAxis(150, 200, 205, seg, opt), 155, 'forward past pivot scrolls by delta');
  eq(followAxis(150, 180, 185, seg, opt), 150, 'forward before pivot does not scroll');
  eq(followAxis(150, 215, 210, seg, opt), 150, 'backward after pivot does not scroll');
  eq(followAxis(150, 195, 190, seg, opt), 145, 'backward before pivot scrolls');
  eq(followAxis(102, 150, 140, seg, opt), 100, 'clamped to first screen');
  eq(followAxis(298, 360, 370, seg, opt), 300, 'clamped to last screen');
  eq(followAxis(150, 200, 200, seg, opt), 150, 'no movement');

  const travel = { perStep: 300, steps: 10, clearFractionAtEnd: true };
  eq(fixedPointTravel(0x1000, 1, 0, travel), 0x1000);
  eq(fixedPointTravel(0x1000, 1, 3, travel), 0x1000 + 900);
  eq(fixedPointTravel(0x1000, -1, 3, travel), 0x1000 - 900);
  eq(fixedPointTravel(0x1000, 1, 10, travel), (0x1000 + 3000) & 0xff00, 'fraction cleared');
  eq(fixedPointTravel(0x1000, 1, 99, travel), (0x1000 + 3000) & 0xff00, 'step clamped');
  eq(fixedPointTravel(0x0010, -1, 1, { perStep: 0x20, steps: 4 }), 0xfff0, '16-bit wrap');
  eq(fixedPointTravel(0x1000, 1, 10, { perStep: 1, steps: 10 }), 0x100a, 'keeps fraction');
  eq(
    [transitionStep(5, 10, 20), transitionStep(15, 10, 20), transitionStep(99, 10, 20)],
    [0, 5, 20],
  );
}

// MaskedTileLookup ---------------------------------------------------------
{
  const opts = { screenSize: 64, height: 64 };
  const entries = [
    { screen: 1, maskX: 0x30, maskY: 0x30, matchX: 0x10, matchY: 0x20, value: 'A', on: true },
    { screen: 1, maskX: 0x00, maskY: 0x00, matchX: 0x00, matchY: 0x00, value: 'B', on: true },
    { screen: 2, maskX: 0x3f, maskY: 0x3f, matchX: 0x05, matchY: 0x06, value: 'C', on: false },
  ];
  const on = (e) => e.on;
  eq(lookupMaskedTile(entries, 64 + 0x15, 0x25, opts, on), 'A', 'masked match');
  eq(lookupMaskedTile(entries, 64 + 0x05, 0x25, opts, on), 'B', 'falls through to next entry');
  eq(lookupMaskedTile(entries, 128 + 5, 6, opts, on), null, 'inactive entry ignored');
  eq(lookupMaskedTile(entries, 128 + 5, 6, opts), 'C', 'default predicate accepts all');
  eq(lookupMaskedTile(entries, 64, -1, opts), null, 'above the map');
  eq(lookupMaskedTile(entries, 64, 64, opts), null, 'below the map');
  eq(lookupMaskedTile(entries, 10, 10, opts), null, 'no entry on screen 0');

  const win = { screenSize: 64, viewWidth: 64, width: 8 };
  const pts = [
    { screen: 0, matchX: 10 },
    { screen: 1, matchX: 0 },
    { screen: 1, matchX: 60 },
    { screen: 3, matchX: 0 },
  ];
  eq(entriesInWindow(pts, 70, 0, 2, win), [pts[1], pts[2]], 'window overlap');
  eq(entriesInWindow(pts, 0, 0, 3, win), [pts[0]], 'right edge is exclusive');
  eq(entriesInWindow(pts, 18, 0, 3, win), [pts[0], pts[1]], 'anchor + width reaches cam');
  eq(entriesInWindow(pts, 19, 0, 0, win), [], 'just past anchor + width');
  eq(entriesInWindow(pts, 70, 1, 1, win), [pts[1], pts[2]], 'screen range filter');
}

// NesFrameClock ------------------------------------------------------------
{
  eq(Math.abs(NES_NTSC_FRAME_MS - 16.639) < 0.001, true);
  eq(Math.abs(NES_PAL_FRAME_MS - 19.997) < 0.001, true);
  const clock = new NesFrameClock(1, (prev, add) => (prev + add) & 255);
  clock.publish(false, 10);
  clock.publish(true, 20);
  clock.publish(false, null, false);
  eq(
    [clock.videoFrames, clock.normalFrames, clock.busyFrames, clock.audioBoundaries],
    [3, 2, 1, 2],
  );
  eq(clock.state, 31, 'state advances on known input, busy or not');
  eq(clock.stateUncertain, true, 'unknown input marks state uncertain');
  clock.publish(false, 250);
  eq(clock.state, (31 + 250) & 255);
  clock.reset(true);
  eq([clock.videoFrames, clock.state, clock.stateUncertain], [0, 25, false], 'preserve state');
  clock.reset();
  eq(clock.state, 1, 'reset restores the initial state');
}

console.log(`PASS extracted engine/NES modules (${checks} checks)`);
