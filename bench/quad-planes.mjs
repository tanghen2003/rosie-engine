// The time PlaneUnit takes for a 320 x 224 picture. Not part of `npm test`.
// Usage: npx tsc -b && node bench/quad-planes.mjs
import { PlaneUnit, SpriteBuffer, perspectivePlane, planeChar } from '@rosie-engine/quad';

const W = 320,
  H = 224,
  FRAMES = 200;
let seed = 12345;
const rand = (n) => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % n;
};
const cells = {
  colors: 16,
  pixels: Uint8Array.from({ length: 256 * 64 }, () => (rand(3) ? rand(16) : 0)),
};
const map = {
  width: 64,
  height: 64,
  size: 8,
  chars: Uint32Array.from({ length: 4096 }, () =>
    planeChar(rand(256), { palette: rand(128), flipX: !rand(2) }),
  ),
};
const sprites = new SpriteBuffer(W, H);
for (let i = 0; i < 40000; i++) sprites.pixels[rand(W * H)] = 0x8000 | rand(32768);
const floor = perspectivePlane({ x: 0, y: 0, angle: 300, height: 48, horizon: 0 }, W, H);

// `scrolls` scroll planes and `rotations` rotation planes, each with `extra` options.
function unit(scrolls, rotations, extra = {}) {
  const u = new PlaneUnit(W, H);
  for (let i = 0; i < 2048; i++) u.colors[i] = rand(32768);
  for (let i = 0; i < scrolls; i++)
    u.setScroll(i, { map, cells, priority: i + 2, scrollX: i * 37, scrollY: i * 11, ...extra });
  for (let i = 0; i < rotations; i++)
    u.setRotation(i, { map, cells, priority: 1, ...floor, ...extra });
  return u;
}
const scaled = unit(2, 0);
for (const i of [0, 1]) scaled.setScroll(i, { map, cells, priority: 2, stepX: 300, stepY: 300 });
const cases = {
  'sprites only': unit(0, 0),
  '1 scroll plane': unit(1, 0),
  '4 scroll planes': unit(4, 0),
  '1 rotation plane': unit(0, 1),
  '2 rotation planes': unit(0, 2),
  '4 scroll, 1 rotation': unit(4, 1),
  'the same, all mixed': unit(4, 1, { mix: 12 }),
  '2 scaled scroll planes': scaled,
};
const out = new Uint8ClampedArray(W * H * 4);
console.log(`${W}x${H} with sprites, median ms of ${FRAMES} frames`);
for (const [name, u] of Object.entries(cases)) {
  const times = [];
  for (let i = 0; i < FRAMES + 50; i++) {
    const t = performance.now();
    u.render(sprites, out);
    if (i >= 50) times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  console.log(`${name.padEnd(24)}${times[FRAMES >> 1].toFixed(2)}`);
}
