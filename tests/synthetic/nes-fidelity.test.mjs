// NES fidelity features (docs/PLAN-nes-fidelity.md): greyscale and emphasis, and the pinned
// default snapshots that keep every new feature off by default. Synthetic data only.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import {
  NesConsole,
  VirtualPpu,
  ChrBanks,
  PpuRenderer,
  maskedIndex,
  maskedColor,
  withEmphasis,
  EMPHASIS_ATTENUATION,
  NES_LINE_WRITES,
} from '@rosie-engine/nes';
import { useNesRender2d } from '@rosie-engine/nes/render2d';
import { nesSpriteOverflow } from '@rosie-engine/nes';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);
// The PPU option that turns line writes on.
const LW = { lineWrites: NES_LINE_WRITES };
const ok = (c, m) => (assert.ok(c, m), checks++);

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

// ---- Line writes: registers from the start of a line ----
function lineScene(c) {
  const ppu = c.ppu;
  ppu.write(0x3f00, [0x0f, 0x16, 0x27, 0x30, 0x0f, 0x01, 0x02, 0x03]);
  ppu.write(0x3f10, [0x0f, 0x2a, 0x2b, 0x2c]);
  // Tile 1 in table 0: colour 1; tile 1 in table 1: colour 2. Every cell is tile 1.
  ppu.write(0x0010, [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  ppu.write(0x1018, [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  ppu.write(0x2000, new Array(960).fill(1));
  ppu.write(0x0020, [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  ppu.setOamEntries([{ x: 100, y: 99, tile: 2, attr: 0, slot: 0 }]); // lines 100-107
}
{
  const c = new NesConsole(system, 'vertical', LW);
  lineScene(c);
  const indices = new Uint8Array(256 * 240);
  const at = (x, y) => indices[y * 256 + x];
  const draw = () =>
    c.renderer.render(c.ppu, system, new Uint8ClampedArray(256 * 240 * 4), { indices });
  draw();
  eq([at(0, 50), at(0, 150), at(100, 103)], [0x16, 0x16, 0x2a], 'no writes');
  c.ppu.setLineWrites([
    { line: 60, target: 'control', backgroundTable: 1 },
    { line: 100, target: 'mask', mask: { greyscale: true } },
    { line: 104, target: 'palette', index: 0x11, value: 0x05 },
    { line: 120, target: 'mask', mask: { showBackground: false } },
    { line: 140, target: 'palette', index: 0x10, value: 0x21 }, // 0x10 is the backdrop
    { line: 140, target: 'mask', mask: { greyscale: false } },
  ]);
  draw();
  eq([at(0, 59), at(0, 60)], [0x16, 0x27], 'pattern table 1 from line 60');
  eq([at(0, 99), at(0, 100)], [0x27, 0x20], 'greyscale from line 100');
  eq([at(100, 103), at(100, 104)], [0x20, 0x00], 'sprite palette write from 104');
  eq([at(0, 119), at(0, 120), at(0, 139), at(0, 140)], [0x20, 0x00, 0x00, 0x21]);
  eq(c.ppu.mask.greyscale, undefined, "the PPU's own mask is the top of the frame");
  eq(c.ppu.palette[0], 0x0f);
  // Sprite pattern table and the left 8 pixels.
  c.ppu.setLineWrites([
    { line: 104, target: 'control', spriteTable: 1 },
    { line: 200, target: 'mask', mask: { backgroundLeft: false } },
  ]);
  draw();
  eq([at(100, 103), at(100, 104)], [0x2a, 0x16], 'sprite tile 2 of table 1 is empty');
  eq([at(7, 199), at(7, 200), at(8, 200)], [0x16, 0x0f, 0x16], 'left 8 hidden from 200');

  // Checks.
  const bad = (w, re) => throws(() => c.ppu.setLineWrites(w), re);
  bad([{ line: 0, target: 'mask', mask: {} }], /lines must not decrease within 1\.\.239/);
  bad([{ line: 240, target: 'mask', mask: {} }], /within/);
  bad(
    [
      { line: 9, target: 'mask', mask: {} },
      { line: 8, target: 'mask', mask: {} },
    ],
    /not decrease/,
  );
  bad([{ line: 9, target: 'mask', mask: { emphasis: 8 } }], /emphasis/);
  bad([{ line: 9, target: 'mask', mask: { showSprites: 1 } }], /mask field showSprites/);
  bad([{ line: 9, target: 'mask', mask: { spriteHeight: 16 } }], /mask field spriteHeight/);
  bad([{ line: 9, target: 'control', backgroundTable: 2 }], /backgroundTable/);
  bad([{ line: 9, target: 'palette', index: 32, value: 1 }], /index/);
  bad([{ line: 9, target: 'palette', index: 1, value: 64 }], /value/);
  bad([{ line: 9, target: 'scroll', x: 1 }], /target scroll/);
  bad([{ line: 9, target: 'mask' }], /a mask write needs a mask/);
  eq(c.ppu.lineWrites.length, 2, 'a refused list leaves the old one');

  // Snapshots: only when there are writes; old snapshots have none.
  const s = JSON.parse(JSON.stringify(c.snapshot()));
  eq(s.ppu.lineWrites.length, 2);
  const d = new NesConsole(system, 'vertical', LW);
  d.restore(s);
  eq(fnv32(d.render()), fnv32(c.render()), 'restored picture');
  eq(d.ppu.lineWrites, c.ppu.lineWrites);
  d.restore(new NesConsole(system).snapshot());
  eq(d.ppu.lineWrites, [], 'an old snapshot clears them');
  c.ppu.setLineWrites([]);
  eq('lineWrites' in c.snapshot().ppu, false, 'no writes, no field');

  // Without the lineWrites option a PPU refuses them (so the code is not bundled).
  const plain = new NesConsole(system);
  plain.ppu.write(0x3f00, [0x21, 0x22]);
  plain.ppu.setScroll(40, 8);
  const before = JSON.stringify(plain.snapshot());
  throws(() => plain.ppu.setLineWrites(s.ppu.lineWrites), /lineWrites: NES_LINE_WRITES/);
  throws(() => plain.restore(s), /lineWrites: NES_LINE_WRITES/, 'nor a snapshot with some');
  eq(JSON.stringify(plain.snapshot()), before, 'the refused restore changed nothing');
  plain.ppu.setLineWrites([]);
  eq(plain.ppu.lineWrites, [], 'clearing needs no option');
  eq(plain.ppu.newLineCursor(), null);
}

// Line writes in render2d, and the overflow flag follows each line's mask.
{
  const a = new NesConsole(system, 'vertical', LW),
    b = new NesConsole(system, 'vertical', LW);
  useNesRender2d(b);
  for (const c of [a, b]) {
    lineScene(c);
    c.ppu.setLineWrites([
      { line: 30, target: 'mask', mask: { emphasis: 2 } },
      { line: 60, target: 'control', backgroundTable: 1 },
      { line: 104, target: 'palette', index: 0x12, value: 0x05 },
      { line: 120, target: 'mask', mask: { showBackground: false, spritesLeft: false } },
    ]);
  }
  eq(fnv32(b.render()), fnv32(a.render()), 'render2d = PpuRenderer');
  eq(b.sprite0Hit, a.sprite0Hit);
  ok(a.sprite0Hit !== null, 'sprite 0 hits');
  const ppu = new VirtualPpu('vertical', LW);
  ppu.setOamEntries(
    Array.from({ length: 9 }, (_, i) => ({ x: i, y: 50, tile: 0, attr: 0, slot: i })),
  );
  ppu.setLineWrites([
    { line: 40, target: 'mask', mask: { showBackground: false, showSprites: false } },
  ]);
  eq(nesSpriteOverflow(ppu), null, 'rendering off from line 40');
  ppu.setLineWrites([
    { line: 55, target: 'mask', mask: { showBackground: false, showSprites: false } },
  ]);
  eq(nesSpriteOverflow(ppu), 51, 'still on at line 51');
  // Line y is evaluated during line y - 1, with that line's mask.
  ppu.setLineWrites([
    { line: 51, target: 'mask', mask: { showBackground: false, showSprites: false } },
  ]);
  eq(nesSpriteOverflow(ppu), 51, 'off from 51: line 51 was evaluated during 50');
  ppu.mask.showBackground = ppu.mask.showSprites = false;
  ppu.setLineWrites([{ line: 51, target: 'mask', mask: { showSprites: true } }]);
  eq(nesSpriteOverflow(ppu), 52, 'on from 51: line 51 was evaluated while off');
}

// ---- CHR ROM banks ----
// A 32 KiB ROM in 1 KiB banks: every tile row of bank b is the byte b (colour 1 pixels).
const rom = Uint8Array.from({ length: 32768 }, (_, i) => ((i & 15) < 8 ? i >> 10 : 0));
{
  const c = new NesConsole(system, 'vertical', {
    chr: new ChrBanks({ rom, bankSize: 1024 }),
    ...LW,
  });
  const ppu = c.ppu;
  eq(Array.from(ppu.chrBanks.banks), [0, 1, 2, 3, 4, 5, 6, 7], 'banks 0..7 at first');
  eq([ppu.read(0x0000), ppu.read(0x0400), ppu.read(0x1c00)], [0, 1, 7]);
  ppu.setChrBank(0, 25);
  eq([ppu.read(0x0000), ppu.read(0x03f0)], [25, 25], 'slot 0 shows bank 25');
  throws(() => ppu.setChrBank(8, 0), /CHR slot 8: must be 0\.\.7/);
  throws(() => ppu.setChrBank(0, 32), /CHR bank 32: must be 0\.\.31/);
  throws(() => ppu.write(0x1ff0, [1, 2, 3]), /CHR ROM/);
  throws(() => ppu.write(0x3fff, [1, 2], 1), /CHR ROM/, 'a run that wraps into it');
  ppu.write(0x2000, [1]); // nametables are still RAM
  throws(() => new VirtualPpu().setChrBank(0, 0), /needs a CHR ROM/);
  throws(
    () => new VirtualPpu('vertical', { chr: new ChrBanks({ rom, bankSize: 3000 }) }),
    /bank size 3000/,
  );
  throws(() => new ChrBanks({ rom: rom.slice(0, 4096), bankSize: 1024 }), /8 KiB/);
  throws(
    () =>
      new VirtualPpu('vertical', {
        chr: new ChrBanks({ rom: new Uint8Array(512 * 1024), bankSize: 8192 }),
      }),
    /256 KiB/,
  );
  const shared = new ChrBanks({ rom, bankSize: 2048 });
  new VirtualPpu('vertical', { chr: shared });
  throws(() => new VirtualPpu('vertical', { chr: shared }), /already belongs to a PPU/);
  const big = new VirtualPpu('vertical', { chr: new ChrBanks({ rom, bankSize: 4096 }) });
  eq(Array.from(big.chrBanks.banks), [0, 1]);
  big.setChrBank(1, 7);
  eq(big.read(0x1000), 28, '4 KiB bank 7 starts with ROM bank 28 of 1 KiB');

  // Picture: background table 0, tile 1 (in slot 0) everywhere; switch the bank under a bar.
  ppu.write(0x3f00, [0x0f, 0x16, 0x27, 0x30]);
  ppu.write(0x2000, new Array(960).fill(1));
  const indices = new Uint8Array(256 * 240);
  const draw = () =>
    c.renderer.render(ppu, system, new Uint8ClampedArray(256 * 240 * 4), { indices });
  ppu.setChrBank(0, 0); // bank 0: rows of byte 0, no pixels
  draw();
  eq(indices[50 * 256 + 7], 0x0f, 'bank 0 tile is empty');
  ppu.setChrBank(0, 1); // byte 1: the last pixel of each row is colour 1
  draw();
  eq([indices[50 * 256 + 6], indices[50 * 256 + 7]], [0x0f, 0x16]);
  ppu.setLineWrites([{ line: 32, target: 'chrBank', slot: 0, bank: 3 }]); // byte 3: colour 1 at x 6, 7
  draw();
  eq([indices[31 * 256 + 6], indices[32 * 256 + 6], indices[32 * 256 + 7]], [0x0f, 0x16, 0x16]);
  eq(ppu.chrBanks.banks[0], 1, 'the line write leaves the PPU bank alone');
  eq(ppu.read(0x0010), 1);
  throws(
    () => ppu.setLineWrites([{ line: 32, target: 'chrBank', slot: 0, bank: 99 }]),
    /CHR bank 99/,
  );
  throws(() => ppu.setLineWrites([{ line: 32, target: 'chrBank', slot: 0 }]), /both fields/);
  throws(
    () =>
      new VirtualPpu('vertical', LW).setLineWrites([
        { line: 32, target: 'chrBank', slot: 0, bank: 1 },
      ]),
    /chrBank needs a CHR ROM/,
  );

  // render2d draws the same.
  const d = new NesConsole(system, 'vertical', {
    chr: new ChrBanks({ rom, bankSize: 1024 }),
    ...LW,
  });
  useNesRender2d(d);
  d.restore(c.snapshot());
  d.ppu.setOamEntries([{ x: 40, y: 20, tile: 1, attr: 0, slot: 0 }]);
  c.ppu.setOamEntries([{ x: 40, y: 20, tile: 1, attr: 0, slot: 0 }]);
  for (const cc of [c, d]) {
    cc.ppu.control.spriteTable = 0;
    cc.ppu.setLineWrites([
      { line: 24, target: 'chrBank', slot: 0, bank: 6 },
      { line: 60, target: 'chrBank', slot: 0, bank: 2 },
    ]);
  }
  eq(fnv32(d.render()), fnv32(c.render()), 'render2d = PpuRenderer with bank switches');
  for (const cc of [c, d]) cc.ppu.setLineWrites([]);
  eq(fnv32(d.render()), fnv32(c.render()), 'and without');

  // Snapshots hold bank numbers and the ROM's hash, not the ROM.
  const s = c.snapshot();
  eq(Object.keys(s.ppu.chrBanks), ['banks', 'romHash']);
  ok(JSON.stringify(s).length < 60000, 'no ROM in the snapshot');
  const e = new NesConsole(system, 'vertical', { chr: new ChrBanks({ rom, bankSize: 1024 }) });
  e.restore(JSON.parse(JSON.stringify(s)));
  eq(Array.from(e.ppu.chrBanks.banks), Array.from(c.ppu.chrBanks.banks));
  eq(fnv32(e.render()), fnv32(c.render()), 'restored picture');
  const other = Uint8Array.from(rom, (v) => v ^ 1);
  const f = new NesConsole(system, 'vertical', {
    chr: new ChrBanks({ rom: other, bankSize: 1024 }),
  });
  f.ppu.setChrBank(2, 9);
  f.ppu.write(0x2000, [7, 7, 7]);
  const before = JSON.stringify(f.snapshot());
  throws(() => f.restore(s), /another CHR ROM/);
  eq(JSON.stringify(f.snapshot()), before, 'a refused snapshot changes nothing');
  throws(() => new NesConsole(system).restore(s), /has CHR ROM banks/);
  throws(() => e.restore(new NesConsole(system).snapshot()), /has no CHR ROM banks/);
}

console.log(`PASS NES fidelity (${checks} checks)`);
