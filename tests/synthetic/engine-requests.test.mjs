// Tests for the 0.2.0 engine changes requested by the workspace integration:
// alias removal, lossless frame input, and scroll splits / sprite policy in snapshots.
import assert from 'node:assert/strict';
import * as core from '@rosie-engine/core';
import * as nes from '@rosie-engine/nes';
const {
  InputMapper,
  GameHarness,
  replayHashes,
  firstDivergence,
  framesFromHeldMasks,
  heldMasks,
  frameEdgeMasks,
  validateFrameInput,
  stateHash,
} = core;
const { NesConsole, VirtualPpu, PpuRenderer, NES_BUTTON } = nes;

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};
const throws = (fn, err) => {
  assert.throws(fn, err);
  checks++;
};

// 1. Deprecated aliases are gone ------------------------------------------------------
for (const name of ['SpriteAtlas', 'NativeOamEntry', 'NativeOamBuffer'])
  eq(name in nes, false, `${name} removed`);
eq(
  ['NesChrTileAtlas', 'NesOamBuffer'].every((n) => n in nes),
  true,
);

// 2. Lossless frame input --------------------------------------------------------------
{
  const { A, B, Start } = NES_BUTTON;
  const m = new InputMapper({ KeyX: A, KeyJ: A, KeyZ: B, Enter: Start });
  eq(m.sampleFrame(), { held: 0 }, 'quiet frame');
  m.press('Enter');
  m.release('Enter');
  eq(
    m.sampleFrame(),
    {
      held: 0,
      edges: [
        { button: Start, down: true },
        { button: Start, down: false },
      ],
    },
    'a tap inside one frame is kept',
  );
  m.press('KeyX');
  m.press('KeyJ'); // same button: no new edge
  m.release('KeyX'); // still held through KeyJ: no edge
  m.press('KeyZ');
  m.command('reset');
  eq(
    m.sampleFrame(),
    {
      held: A | B,
      edges: [
        { button: A, down: true },
        { button: B, down: true },
      ],
      commands: ['reset'],
    },
    'changes and commands in order',
  );
  m.releaseAll();
  eq(
    m.sampleFrame(),
    {
      held: 0,
      edges: [
        { button: A, down: false },
        { button: B, down: false },
      ],
    },
    'releaseAll records releases',
  );
  m.press('KeyZ');
  m.sampleFrame();
  m.rebind({ KeyZ: A });
  eq(
    m.sampleFrame().edges,
    [
      { button: A, down: true },
      { button: B, down: false },
    ],
    'rebinding while held records the change',
  );
  throws(() => m.command(''), RangeError);

  eq(
    frameEdgeMasks({
      held: 0,
      edges: [
        { button: 8, down: true },
        { button: 8, down: false },
      ],
    }),
    { pressed: 8, released: 8 },
  );
  eq(frameEdgeMasks({ held: 3 }), { pressed: 0, released: 0 });
  throws(() => validateFrameInput({ held: -1 }), RangeError);
  throws(() => validateFrameInput({ held: 0, edges: [{ button: 3, down: true }] }), RangeError);
  throws(() => validateFrameInput({ held: 0, edges: [{ button: 1, down: 1 }] }), RangeError);
  throws(() => validateFrameInput({ held: 0, commands: [''] }), RangeError);
  throws(() => validateFrameInput(null), RangeError);

  // Version-1 tapes convert exactly: held masks survive, edges follow mask changes.
  const masks = [0, 1, 3, 2, 2, 0, 0x80000000, 0];
  const frames = framesFromHeldMasks(masks);
  eq(heldMasks(frames), masks);
  eq(frames.slice(0, 4), [
    { held: 0 },
    { held: 1, edges: [{ button: 1, down: true }] },
    { held: 3, edges: [{ button: 2, down: true }] },
    { held: 2, edges: [{ button: 1, down: false }] },
  ]);
  eq(
    frames[6],
    { held: 0x80000000, edges: [{ button: 0x80000000, down: true }] },
    'top bit handled',
  );
  eq(framesFromHeldMasks([1], 1), [{ held: 1 }], 'initial mask');
  throws(() => framesFromHeldMasks([1.5]), RangeError);

  // A game reading edges sees taps that a held-mask game would miss.
  const TapCounter = {
    init: () => ({ taps: 0, held: 0 }),
    step(s, input) {
      if (typeof input === 'number') s.held = input;
      else {
        s.taps += frameEdgeMasks(input).pressed & NES_BUTTON.Start ? 1 : 0;
        if (input.commands?.includes('reset')) s.taps = 0;
        s.held = input.held;
      }
      return [];
    },
    present() {},
    snapshot: (s) => ({ ...s }),
    restore: (d) => ({ ...d }),
  };
  const h = new GameHarness(TapCounter, null, 0);
  const live = new InputMapper({ Enter: NES_BUTTON.Start });
  live.press('Enter');
  live.release('Enter');
  const tapFrame = live.sampleFrame();
  h.advance(tapFrame);
  tapFrame.edges.length = 0; // caller mutation must not alter the recorded tape
  h.advance({ held: 0 });
  live.command('reset');
  h.advance(live.sampleFrame());
  h.advance({ held: 0, edges: [{ button: NES_BUTTON.Start, down: true }] });
  eq(h.state.taps, 1);
  eq(h.tape.inputs[0].edges.length, 2, 'tape keeps its own copy');
  const hashes = [];
  const h2 = new GameHarness(TapCounter, null, 0);
  for (const f of h.tape.inputs) (h2.advance(f), hashes.push(h2.hash()));
  eq(firstDivergence(hashes, replayHashes(TapCounter, h.tape)), 0, 'frame-input tapes replay');
  const restored = GameHarness.restore(TapCounter, null, JSON.parse(JSON.stringify(h.snapshot())));
  eq([restored.frame, restored.hash()], [4, h.hash()]);
  eq(
    stateHash(h.tape) === stateHash(JSON.parse(JSON.stringify(h.tape))),
    true,
    'tapes are plain data',
  );
  throws(() => h.advance({ held: 1.5 }), RangeError);
  throws(() => h.advance(new Map()), TypeError);
  throws(() => h.advance(-2), RangeError);
  // Number tapes keep working unchanged.
  const nh = new GameHarness(TapCounter, null, 0);
  nh.advance(3);
  eq([nh.state.held, nh.tape.inputs], [3, [3]]);
}

// 3. Scroll splits and sprite policy survive snapshots -----------------------------------
{
  const system = Array.from({ length: 64 }, (_, i) => [i, 0, 0]);
  const build = (c) => {
    const ppu = c.ppu;
    ppu.chr.fill(0xff, 16, 24); // tile 1: color 1
    ppu.write(0x3f00, [0x0f, 0x11, 0x12, 0x13]);
    ppu.write(0x3f10, [0x0f, 0x21, 0x22, 0x23]);
    ppu.write(0x2400, new Array(960).fill(1)); // only logical nametable 1 is filled
    for (let i = 0; i < 12; i++) ppu.oam.set([99, 1, 0, i * 10], i * 4); // 12 sprites on one line
  };
  const a = new NesConsole(system);
  build(a);
  a.ppu.setScrollSplits([
    { line: 32, x: 256, y: 0 },
    { line: 200, x: -1, y: 480 },
  ]);
  a.spriteLimit = false;
  eq(
    a.ppu.scrollSplits,
    [
      { line: 32, x: 256, y: 0 },
      { line: 200, x: 511, y: 0 },
    ],
    'coordinates wrap',
  );
  eq(
    [a.ppu.scrollAt(31), a.ppu.scrollAt(32), a.ppu.scrollAt(239)],
    [
      { x: 0, y: 0 },
      { x: 256, y: 0 },
      { x: 511, y: 0 },
    ],
  );
  const idx = new Uint8Array(256 * 240);
  new PpuRenderer().render(a.ppu, system, new Uint8ClampedArray(256 * 240 * 4), { indices: idx });
  eq([idx[31 * 256 + 5], idx[32 * 256 + 5]], [0x0f, 0x11], 'split takes effect at its line');
  const before = Buffer.from(a.render());
  eq(before[(100 * 256 + 115) * 4], 0x21, 'twelfth sprite drawn with the limit off');

  const b = new NesConsole(system);
  b.restore(JSON.parse(JSON.stringify(a.snapshot())));
  const after = Buffer.from(b.render());
  let diff = 0;
  for (let p = 0; p < before.length; p += 4) if (before[p] !== after[p]) diff++;
  eq(diff, 0, 'restored console renders identical pixels');
  eq([b.spriteLimit, b.ppu.scrollSplits.length], [false, 2]);

  // Snapshots from 0.1.0 (no splits, no sprite policy) still restore, with defaults.
  const old = a.snapshot();
  delete old.ppu.scrollSplits;
  delete old.spriteLimit;
  const c = new NesConsole(system);
  c.restore(old);
  eq([c.spriteLimit, c.ppu.scrollSplits], [true, []]);

  // The callback still overrides splits for a line, and is documented as not snapshotted.
  a.renderOptions = { scanlineScroll: (y) => (y === 40 ? { x: 0, y: 0 } : undefined) };
  a.render();
  const viaCallback = new Uint8Array(256 * 240);
  new PpuRenderer().render(a.ppu, system, new Uint8ClampedArray(256 * 240 * 4), {
    indices: viaCallback,
    ...a.renderOptions,
  });
  eq([viaCallback[40 * 256 + 5], viaCallback[41 * 256 + 5]], [0x0f, 0x11]);

  const p = new VirtualPpu();
  throws(() => p.setScrollSplits([{ line: 0, x: 0, y: 0 }]), RangeError);
  throws(() => p.setScrollSplits([{ line: 240, x: 0, y: 0 }]), RangeError);
  throws(
    () =>
      p.setScrollSplits([
        { line: 5, x: 0, y: 0 },
        { line: 5, x: 0, y: 0 },
      ]),
    RangeError,
  );
  throws(() => p.setScrollSplits([{ line: 1.5, x: 0, y: 0 }]), RangeError);
  p.setScrollSplits([{ line: 10, x: 1, y: 1 }]);
  p.setScrollSplits([]);
  eq(p.scrollSplits, [], 'cleared');
}

console.log(`PASS engine requests 0.2.0 (${checks} checks)`);
