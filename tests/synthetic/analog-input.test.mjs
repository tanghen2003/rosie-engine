// 0.14.0: analog axes. FrameInput.axes, InputMapper.setAxis, version-4 tapes, and
// @rosie-engine/web reading sticks and triggers with a dead zone.
import assert from 'node:assert/strict';
import {
  AXIS_MAX,
  AXIS_MIN,
  AXIS_TAPE_VERSION,
  InputMapper,
  TAPE_FORMAT,
  TAPE_VERSION,
  decodeTape,
  encodeTape,
  frameAxis,
  validateFrameInput,
} from '@rosie-engine/core';
import {
  DEFAULT_DEAD_ZONE,
  STANDARD_AXES,
  STANDARD_AXIS,
  STANDARD_GAMEPAD,
  bindInput,
  quantizeAxis,
} from '@rosie-engine/web';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, m) => (assert.throws(f, RangeError, m), checks++);

// ---- FrameInput ----
{
  eq([AXIS_MIN, AXIS_MAX], [-128, 127]);
  const f = { held: 1, axes: [AXIS_MIN, 0, AXIS_MAX] };
  eq(validateFrameInput(f), f, 'axes at both ends are valid');
  eq([frameAxis(f, 0), frameAxis(f, 2), frameAxis(f, 9)], [-128, 127, 0], 'missing axis is 0');
  eq([frameAxis({ held: 0 }, 0), frameAxis(5, 0)], [0, 0], 'no axes / a plain mask');
  throws(() => validateFrameInput({ held: 0, axes: [128] }), 'above AXIS_MAX');
  throws(() => validateFrameInput({ held: 0, axes: [-129] }), 'below AXIS_MIN');
  throws(() => validateFrameInput({ held: 0, axes: [0.5] }), 'not an integer');
  throws(() => validateFrameInput({ held: 0, axes: 3 }), 'not an array');
}

// ---- InputMapper ----
{
  const m = new InputMapper({ Space: 1 });
  eq(m.sampleFrame(), { held: 0 }, 'no axes key while nothing was set');
  m.setAxis(1, -40);
  eq(m.axes, [0, -40]);
  eq(m.sampleFrame(), { held: 0, axes: [0, -40] }, 'axes carried on the frame');
  eq(m.sampleFrame(), { held: 0, axes: [0, -40] }, 'axes are a state, not an edge');
  m.setAxis(3, 0);
  eq(m.axes, [0, -40], 'trailing centered axes are left out');
  m.setAxis(1, 0);
  eq(m.sampleFrame(), { held: 0 }, 'all centered: no axes key');
  m.setAxis(0, 9);
  m.press('Space');
  m.releaseAll();
  eq(m.sampleFrame().axes, undefined, 'releaseAll centers the axes');
  const a = new InputMapper({});
  a.setAxis(0, 5);
  const frame = a.sampleFrame();
  frame.axes[0] = 99;
  eq(a.axes, [5], 'a sampled frame does not share the mapper array');
  throws(() => m.setAxis(0, 128), 'value range');
  throws(() => m.setAxis(0, 1.5), 'integer value');
  throws(() => m.setAxis(-1, 0), 'index');
  throws(() => m.setAxis(256, 0), 'index limit');
}

// ---- tapes ----
{
  const buttonsOnly = { seed: 7, inputs: [{ held: 0 }, { held: 1 }, { held: 1, axes: [] }] };
  eq(encodeTape(buttonsOnly).version, TAPE_VERSION, 'no analog values: still version 2');
  eq(TAPE_VERSION, 2);
  eq(AXIS_TAPE_VERSION, 4);

  const tape = {
    seed: 7,
    inputs: [
      { held: 0 },
      { held: 0 },
      { held: 0, axes: [20, -3] },
      { held: 0, axes: [20, -3] },
      { held: 0, axes: [21, -3] },
      { held: 2, edges: [{ button: 2, down: true }], axes: [21, -3] },
      { held: 2, commands: ['reset'] },
      { held: 2 },
    ],
  };
  const file = encodeTape(tape);
  eq(file.version, AXIS_TAPE_VERSION, 'analog values: version 4');
  eq(
    file.frames,
    [
      [2, 0],
      [2, 0, [20, -3]],
      [1, 0, [21, -3]],
      { h: 2, e: [2, 1], a: [21, -3] },
      { h: 2, c: ['reset'] },
      [1, 2],
    ],
    'runs split when the axes change',
  );
  eq(decodeTape(JSON.parse(JSON.stringify(file))), tape, 'round trip through JSON');
  const decoded = decodeTape(file).inputs;
  decoded[2].axes[0] = 99;
  eq(decoded[3].axes, [20, -3], 'frames of one run do not share an axes array');

  const v = (version, frames) => ({ format: TAPE_FORMAT, version, seed: 1, frames });
  throws(() => decodeTape(v(2, [[1, 0, [1]]])), 'a version-2 tape has no axes in runs');
  throws(() => decodeTape(v(2, [{ h: 0, a: [1] }])), 'nor in frames');
  throws(() => decodeTape(v(4, [[1, 0, [200]]])), 'axis range checked in runs');
  throws(() => decodeTape(v(4, [{ h: 0, a: [1.5] }])), 'axis checked in frames');
  throws(() => decodeTape(v(4, [[1, 0, 5]])), 'run axes must be an array');
  throws(() => decodeTape(v(4, [[1, 0, [], 3]])), 'run of four');
  eq(decodeTape(v(4, [[2, 0, []]])).inputs, [{ held: 0 }, { held: 0 }], 'empty axes = none');
  throws(() => encodeTape({ seed: 0, inputs: [{ held: 0, axes: [500] }] }), 'encode validates');
}

// ---- web: quantizeAxis ----
{
  eq(DEFAULT_DEAD_ZONE, 0.15);
  eq(
    [0, 0.1, -0.15, 1, -1, 2, -5].map((x) => quantizeAxis(x)),
    [0, 0, 0, 127, -128, 127, -128],
    'dead zone and clamping',
  );
  eq([quantizeAxis(0.66), quantizeAxis(-0.66)], [76, -77], '60% past the dead zone');
  eq([quantizeAxis(0.5, 0), quantizeAxis(-0.5, 0)], [64, -64], 'no dead zone');
  eq([quantizeAxis(NaN), quantizeAxis(Infinity)], [0, 0], 'broken values read as centered');
  ok(Object.is(quantizeAxis(-0.151), 0), 'never -0');
  throws(() => quantizeAxis(0, 1), 'dead zone below 1');
  throws(() => quantizeAxis(0, -0.1), 'dead zone not negative');
}

// ---- web: bindInput reads sticks and triggers ----
{
  const target = new EventTarget();
  const mapper = new InputMapper({ 'pad-a': 1 });
  let pad = null;
  const input = bindInput(mapper, {
    keys: [],
    target,
    gamepad: STANDARD_GAMEPAD,
    axes: STANDARD_AXES,
    getGamepads: () => [pad],
  });
  const buttons = Array.from({ length: 8 }, () => ({ pressed: false }));
  buttons[0] = { pressed: true };
  buttons[7] = { pressed: true, value: 1 };
  buttons[6] = { pressed: false, value: 0.05 };
  pad = { buttons, axes: [1, -1, 0.05, 0.66] };
  input.poll();
  const f = mapper.sampleFrame();
  eq(f.held, 1, 'buttons still work');
  eq(
    [
      frameAxis(f, STANDARD_AXIS.LeftX),
      frameAxis(f, STANDARD_AXIS.LeftY),
      frameAxis(f, STANDARD_AXIS.RightX),
      frameAxis(f, STANDARD_AXIS.RightY),
      frameAxis(f, STANDARD_AXIS.LeftTrigger),
      frameAxis(f, STANDARD_AXIS.RightTrigger),
    ],
    [127, -128, 0, 76, 0, 127],
    'sticks, dead zone and triggers',
  );
  pad = { buttons: [{ pressed: false }, , , , , , , { pressed: true }], axes: [] };
  input.poll();
  eq(mapper.sampleFrame().axes, [0, 0, 0, 0, 0, 127], 'a trigger without value reads pressed');
  pad = null;
  input.poll();
  eq(mapper.sampleFrame(), { held: 0 }, 'unplugging centers every axis');
  input.dispose();

  const custom = new InputMapper({});
  const one = bindInput(custom, {
    keys: [],
    target,
    axes: [(p) => p.axes[2]],
    deadZone: 0,
    getGamepads: () => [{ buttons: [], axes: [0, 0, -0.5] }],
  });
  one.poll();
  eq(custom.sampleFrame(), { held: 0, axes: [-64] }, 'custom axis map and dead zone');
  one.dispose();
  throws(() => bindInput(custom, { keys: [], target, deadZone: 1 }), 'bad dead zone up front');

  const none = new InputMapper({});
  bindInput(none, { keys: [], target, getGamepads: () => [pad] }).poll();
  eq(none.sampleFrame(), { held: 0 }, 'no axes option: nothing recorded');
}

console.log(`PASS analog input 0.14.0 (${checks} checks)`);
