// Synthetic performance benchmark for the lower layers. Not part of `npm test`.
// Usage: npm run bench [-- --json out.json]
// All data is generated: random CHR bytes, random nametable, random OAM layouts.
import { writeFileSync } from 'node:fs';
import {
  SpriteRenderer,
  DirectSheetBank,
  directTileHex,
  backgroundAtlasReader,
} from '@rosie-engine/nes';
import { NesNametableMemory } from '@rosie-engine/nes';
import { buildOam } from '@rosie-engine/nes';
import { rasterSpriteParts } from '@rosie-engine/nes';
import { NesPaletteRam } from '@rosie-engine/nes';
import { VirtualPpu } from '@rosie-engine/nes';
import { PpuRenderer } from '@rosie-engine/nes';
import { stateHash } from '@rosie-engine/core';
import { defineObjectTable } from '@rosie-engine/core';

let seed = 12345;
const rand = (n) => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed % n;
};
const chr = Uint8Array.from({ length: 4096 }, () => rand(256));
const page = Uint8Array.from({ length: 1024 }, () => rand(256));
const system = Array.from({ length: 64 }, (_, i) => [i * 4, i * 2, i]);
const graphics = { chr, spriteRGB: (attr, i) => system[(attr & 3) * 4 + i] };
const palette = new NesPaletteRam(Array.from({ length: 32 }, (_, i) => i));

// 16 objects of 4 parts each, spread over the screen: a busy but legal frame.
const objects = Array.from({ length: 16 }, (_, slot) => ({
  slot,
  x: 16 + rand(200),
  y: 16 + rand(190),
  flip: rand(2) === 1,
  parts: Array.from({ length: 4 }, (_, i) => ({
    tile: rand(256),
    attr: rand(4),
    dx: (i & 1) * 8,
    dy: (i >> 1) * 8,
  })),
}));
const oam = buildOam(objects, [], { slots: 32, reverse: false });
const bg = new Uint8Array(256 * 240);
const out = new Uint8ClampedArray(256 * 240 * 4);
const partsOut = new Uint8ClampedArray(32 * 32 * 4);
const parts = objects[0].parts;

// A direct-sheet bank with guards for every tile, so guard checks run on each lookup.
const guards = {};
for (let t = 0; t < 256; t++) {
  let h = '';
  for (let i = 0; i < 16; i++) h += chr[t * 16 + i].toString(16).padStart(2, '0');
  guards[t] = h;
}
const fakeCanvas = () => ({
  width: 0,
  height: 0,
  getContext: () => ({
    drawImage() {},
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  }),
});
const bank = new DirectSheetBank(fakeCanvas);
const bgGuards = { ...guards, 255: '00'.repeat(16) }; // last tile mismatches: full scan, then miss
bank.add(
  {
    name: 'bg',
    stage: 0,
    size: [128, 128],
    uri: '',
    guards: bgGuards,
    background: true,
    frames: [],
  },
  {},
);
const sheetParts = objects[1].parts;
const sheetGuards = { ...guards, [sheetParts[3].tile]: '00'.repeat(16) };
bank.add(
  {
    name: 'spr',
    stage: 0,
    size: [128, 128],
    uri: '',
    guards: sheetGuards,
    frames: [{ rect: [0, 0, 16, 16], parts: sheetParts }],
  },
  {},
);
const sheetOam = oam.filter((e) => e.slot === 1);

function time(name, iterations, fn) {
  for (let i = 0; i < Math.min(50, iterations); i++) fn(i); // warm-up
  const samples = [];
  for (let r = 0; r < 7; r++) {
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < iterations; i++) fn(i);
    samples.push(Number(process.hrtime.bigint() - t0) / 1e3 / iterations);
  }
  samples.sort((a, b) => a - b);
  return { name, usPerOp: +samples[3].toFixed(2), best: +samples[0].toFixed(2) };
}

const renderer = new SpriteRenderer();
const vppu = new VirtualPpu('vertical');
vppu.chr.set(chr, 0);
vppu.chr.set(chr, 4096);
vppu.write(0x2000, page);
vppu.write(0x2400, page);
vppu.write(
  0x3f00,
  Array.from({ length: 32 }, (_, i) => i),
);
vppu.setOamEntries(oam);
vppu.setScroll(77, 0);
const ppuRenderer = new PpuRenderer();
const table = defineObjectTable(32, {
  type: 'u8',
  x: 'i32',
  y: 'i32',
  vx: 'i16',
  vy: 'i16',
  hp: 'u8',
  timer: 'u16',
});
for (let i = 0; i < 24; i++) table.spawn(0, 31, { type: 1 + (i % 5), x: i * 300, y: i * 200 });
const results = [
  time('SpriteRenderer.render (64 entries)', 400, () => renderer.render(oam, graphics, bg, out)),
  time('SpriteRenderer.partsRGBA (4 parts)', 5000, () =>
    renderer.partsRGBA(parts, graphics, 0, 0, 32, 32, partsOut),
  ),
  time('rasterSpriteParts (4 parts)', 5000, () =>
    rasterSpriteParts(
      parts,
      chr,
      palette,
      system,
      { ox: 0, oy: 0, width: 32, height: 32 },
      partsOut,
    ),
  ),
  time('NesNametableMemory.visibleIndices', 300, () =>
    NesNametableMemory.visibleIndices(page, chr),
  ),
  time('buildOam (16 objects x 4 parts)', 20000, (i) =>
    buildOam(objects, [], { slots: 32, reverse: (i & 1) === 1 }),
  ),
  time('PpuRenderer.render (full frame, scrolled, 64 sprites)', 200, () =>
    ppuRenderer.render(vppu, system, out),
  ),
  time('stateHash (32-slot object table + small state)', 500, () =>
    stateHash({ tick: 1, rng: 2, table: table.snapshot() }),
  ),
  time('DirectSheetBank.backgroundReader (256-tile guard scan)', 2000, () =>
    bank.backgroundReader(chr),
  ),
  time('DirectSheetBank.frame (4-tile guard check)', 20000, () => bank.frame(sheetOam, chr)),
  // The previous guard method (hex string per tile), kept here as the comparison point.
  time('previous: 256-tile hex guard scan + fallback', 2000, () => {
    Array.from({ length: 256 }, (_, t) => directTileHex(chr, t) === bgGuards[t]).every(Boolean);
    return backgroundAtlasReader(chr);
  }),
  time('previous: 4-tile hex guard check', 20000, () =>
    sheetParts.every((p) => directTileHex(chr, p.tile) === sheetGuards[p.tile]),
  ),
];

const width = Math.max(...results.map((r) => r.name.length));
for (const r of results)
  console.log(`${r.name.padEnd(width)}  ${String(r.usPerOp).padStart(9)} µs/op`);
const jsonAt = process.argv.indexOf('--json');
if (jsonAt > 0) writeFileSync(process.argv[jsonAt + 1], JSON.stringify(results, null, 2) + '\n');
