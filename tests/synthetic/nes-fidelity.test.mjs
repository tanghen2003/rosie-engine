// NES fidelity features (docs/PLAN-nes-fidelity.md): greyscale and emphasis, and the pinned
// default snapshots that keep every new feature off by default. Synthetic data only.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import {
  NesConsole,
  VirtualPpu,
  PpuRenderer,
  maskedIndex,
  maskedColor,
  withEmphasis,
  EMPHASIS_ATTENUATION,
} from '@rosie-engine/nes';
import { useNesRender2d } from '@rosie-engine/nes/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);

const system = Array.from({ length: 64 }, (_, i) => [i * 4, i * 2, 255 - i * 4]);
const snapshotHash = (c) => fnv32(new TextEncoder().encode(JSON.stringify(c.snapshot())));

// ---- Default snapshots are pinned: features that are off must not change them ----
{
  const a = new NesConsole(system);
  eq(snapshotHash(a), '8e0d4687', 'a new console');
  a.ppu.write(0x3f00, [0x0f, 0x16, 0x27, 0x30]);
  a.ppu.setOamEntries([{ x: 10, y: 20, tile: 3, attr: 1, slot: 0 }]);
  a.ppu.setScrollSplits([{ line: 32, x: 8, y: 0 }]);
  a.ppu.mask.backgroundLeft = false;
  a.apu.playMusic('song');
  a.apu.tick();
  eq(snapshotHash(a), 'e2df7e25', 'a console in use');
  eq(snapshotHash(new NesConsole(system, 'horizontal', { width: 427 })), 'ec4b5d21', 'wide');
  // A mask with the new fields set to their defaults snapshots the same.
  a.ppu.mask.greyscale = false;
  a.ppu.mask.emphasis = 0;
  eq(snapshotHash(a), 'e2df7e25', 'greyscale false, emphasis 0');
  a.ppu.mask.emphasis = 8; // only bits 0..2 are emphasis
  eq(snapshotHash(a), 'e2df7e25', 'emphasis 8 is 0');
}

// ---- Greyscale and emphasis: the colour rules ----
{
  eq([maskedIndex(0x16), maskedIndex(0x16, true), maskedIndex(0x2a, true)], [0x16, 0x10, 0x20]);
  eq(maskedIndex(0x7f), 0x3f, 'six bits');
  eq(maskedColor(system, 0x05), system[5], 'no mask');
  eq(maskedColor(system, 0x05, { greyscale: true }), system[0], 'greyscale');
  const a = EMPHASIS_ATTENUATION;
  const [r, g, b] = system[0x21];
  eq(maskedColor(system, 0x21, { emphasis: 1 }), [r, (g * a) >> 8, (b * a) >> 8], 'red');
  eq(maskedColor(system, 0x21, { emphasis: 2 }), [(r * a) >> 8, g, (b * a) >> 8], 'green');
  eq(maskedColor(system, 0x21, { emphasis: 4 }), [(r * a) >> 8, (g * a) >> 8, b], 'blue');
  const all = [(r * a) >> 8, (g * a) >> 8, (b * a) >> 8];
  eq(maskedColor(system, 0x21, { emphasis: 7 }), all, 'all three: every channel dimmed');
  eq(maskedColor(system, 0x21, { emphasis: 3 }), all, 'red and green dim each other, and blue');
  eq(maskedColor(system, 0x21, { emphasis: 5 }), all, 'red and blue');
  eq(maskedColor(system, 0x21, { emphasis: 9 }), maskedColor(system, 0x21, { emphasis: 1 }));
  // A 512-colour palette is looked up, not derived.
  const full = Array.from({ length: 512 }, (_, i) => [i >> 6, i & 63, 7]);
  for (let e = 0; e < 8; e++)
    for (const v of [0, 0x16, 0x3f])
      eq(maskedColor(full, v, { emphasis: e }), [e, v, 7], `512: set ${e}, ${v}`);
  eq(maskedColor(full, 0x16, { emphasis: 3, greyscale: true }), [3, 0x10, 7]);
  const derived = withEmphasis(system);
  eq(derived.length, 512);
  for (let e = 0; e < 8; e++)
    eq(maskedColor(derived, 0x2c, { emphasis: e }), maskedColor(system, 0x2c, { emphasis: e }));
  throws(() => withEmphasis(system.slice(0, 10)), /64 colors/);
}

// ---- Greyscale and emphasis in the picture ----
{
  const ppu = new VirtualPpu('vertical');
  ppu.write(0x3f00, [0x16, 0x2a, 0x2a, 0x2a]);
  ppu.write(0x0010, [0xff]); // tile 1, row 0: colour 1
  ppu.write(0x2000, [1]);
  const r = new PpuRenderer();
  const out = new Uint8ClampedArray(256 * 240 * 4),
    indices = new Uint8Array(256 * 240);
  const px = (x, y) => Array.from(out.subarray((y * 256 + x) * 4, (y * 256 + x) * 4 + 3));
  r.render(ppu, system, out, { indices });
  eq([indices[0], indices[1 * 256]], [0x2a, 0x16], 'tile and backdrop');
  ppu.mask.greyscale = true;
  r.render(ppu, system, out, { indices });
  eq([indices[0], indices[1 * 256]], [0x20, 0x10], 'greyscale, backdrop included');
  eq(px(0, 0), system[0x20]);
  ppu.mask.greyscale = false;
  ppu.mask.emphasis = 4;
  r.render(ppu, system, out, { indices });
  eq(indices[1 * 256], 0x16, 'emphasis leaves indices alone');
  eq(px(5, 100), maskedColor(system, 0x16, { emphasis: 4 }), 'emphasised backdrop');
  r.render(ppu, withEmphasis(system), out);
  eq(px(5, 100), maskedColor(system, 0x16, { emphasis: 4 }), '512-colour palette, same');
}

// ---- Snapshots hold greyscale and emphasis only when on; restore clears them ----
{
  const a = new NesConsole(system),
    b = new NesConsole(system);
  a.ppu.mask.greyscale = true;
  a.ppu.mask.emphasis = 5;
  const s = a.snapshot();
  eq([s.ppu.mask.greyscale, s.ppu.mask.emphasis], [true, 5]);
  b.restore(JSON.parse(JSON.stringify(s)));
  eq(b.ppu.mask, a.ppu.mask, 'restored');
  eq(fnv32(b.render()), fnv32(a.render()), 'same picture');
  b.restore(new NesConsole(system).snapshot());
  eq(Object.keys(b.ppu.mask).length, 4, 'an old snapshot turns them off');
  eq(snapshotHash(b), '8e0d4687');
}

// ---- render2d draws them the same ----
{
  const a = new NesConsole(system),
    b = new NesConsole(withEmphasis(system));
  useNesRender2d(b);
  for (const c of [a, b]) {
    c.ppu.write(0x3f00, [0x0f, 0x16, 0x27, 0x30, 0x0f, 0x2c]);
    c.ppu.write(0x0010, [0xf0, 0, 0, 0, 0, 0, 0, 0, 0x0f]);
    c.ppu.write(0x2000, [1, 1, 1, 0, 1]);
    c.ppu.setOamEntries([{ x: 30, y: 3, tile: 1, attr: 1, slot: 0 }]);
  }
  for (let e = 0; e < 16; e++) {
    for (const c of [a, b]) {
      c.ppu.mask.emphasis = e & 7;
      c.ppu.mask.greyscale = e >= 8;
    }
    eq(fnv32(b.render()), fnv32(a.render()), `render2d, mask ${e}`);
  }
}

console.log(`PASS NES fidelity (${checks} checks)`);
