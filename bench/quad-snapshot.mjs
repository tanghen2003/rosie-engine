// The time and size of a quad console's snapshots: a usual game's memory (some 130 KiB of
// textures and two planes), and all of both memories in use. A frame changes a color table,
// 40 map entries and the planes' scrolling. Not part of `npm test`.
// Usage: npx tsc -b && node bench/quad-snapshot.mjs
import { QuadConsole, planeChar } from '@rosie-engine/quad';

const FRAMES = 200;
const noise = (n, max) => Uint8Array.from({ length: n }, (_, i) => (i * 7919) % max);
const median = (list) => list.sort((a, b) => a - b)[list.length >> 1].toFixed(2);

function console32(textures, planes, cells) {
  const out = new QuadConsole();
  const tables = [];
  for (let i = 0; i < textures; i++) {
    const table = Uint16Array.from({ length: 16 }, (_, k) => 0x8000 | (k * 999 + i));
    tables.push(table);
    out.sprites.vram.load({
      w: 64,
      h: 64,
      texels: noise(4096, 13 + (i % 3)).map((t, k) => (k === i ? 0 : t)),
      table,
    });
  }
  const maps = [];
  for (let i = 0; i < planes; i++) {
    const chars = Uint32Array.from({ length: 4096 }, (_, k) => planeChar((k + i) % cells));
    maps.push(chars);
    const map = { width: 64, height: 64, size: 8, chars };
    out.planes.setScroll(i, {
      map,
      cells: { colors: 16, pixels: noise(cells * 64, 16 - i) },
      priority: 1 + i,
      ...(i < 2 ? { lineX: new Int16Array(224) } : {}),
    });
  }
  const change = (t) => {
    tables[0][1 + (t % 15)] ^= 0x155;
    for (let k = 0; k < 40; k++) maps[0][(t * 40 + k) % 4096] = planeChar((t + k) % cells);
    for (let i = 0; i < planes; i++) {
      const o = out.planes.scroll(i);
      out.planes.setScroll(i, { ...o, scrollX: t });
    }
  };
  return { out, change };
}

// Bytes a snapshot holds that the one before does not: strings by their units (8 bits where
// they fit), everything else as JSON.
function growth(s, before) {
  const strings = (x) => [...x.sprites.vram.arrays, ...x.planes.arrays].flatMap((a) => a.blocks);
  const old = new Set(before ? strings(before) : []);
  const size = (b) => b.length * (/[^\0-\xff]/.test(b) ? 2 : 1);
  const rest = JSON.stringify(s, (k, v) => (k === 'blocks' ? undefined : v)).length;
  return strings(s).reduce((n, b) => n + (old.has(b) ? 0 : size(b)), rest);
}

for (const [name, ...size] of [
  ['usual', 64, 2, 1024],
  ['all memory used', 225, 4, 3500],
]) {
  const { out, change } = console32(...size);
  const times = [],
    back = [];
  const t0 = performance.now();
  let last = out.snapshot();
  const first = performance.now() - t0,
    firstSize = growth(last, null);
  let grown = 0;
  for (let t = 0; t < FRAMES; t++) {
    change(t);
    const a = performance.now();
    const s = out.snapshot();
    times.push(performance.now() - a);
    grown = growth(s, last);
    last = s;
    const b = performance.now();
    out.restore(structuredClone(s));
    back.push(performance.now() - b);
    last = out.snapshot();
  }
  const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
  console.log(
    `${name}: ${(out.sprites.vram.used / 1024).toFixed(0)} KiB of sprite memory\n` +
      `  first ${first.toFixed(2)} ms, ${kb(firstSize)}; then ${median(times)} ms, ${kb(grown)}; ` +
      `restored in ${median(back)} ms`,
  );
}
