// Draws docs/media/quad-planes.png: a perspective floor on a rotation plane, hills and
// mist on scroll planes, a crate behind the mist and a pillar in front of it, all made up
// here by code.
//
//   npx tsc -b && node scripts/quad-planes.mjs [out.png]
import fs from 'node:fs';
import {
  PLANE_ONE,
  PlaneUnit,
  QuadProcessor,
  paletteCode,
  perspectivePlane,
  planeChar,
  quadColor,
} from '@rosie-engine/quad';
import { encodePng } from './media/encode.mjs';

const W = 320,
  H = 224,
  HORIZON = 112;
const unit = new PlaneUnit(W, H);

// Cells and a map from a picture: `color(x, y)` gives each pixel's color number.
function plane(width, height, colors, palette, color) {
  const cols = width / 8,
    rows = height / 8;
  const pixels = new Uint8Array(width * height),
    chars = new Uint32Array(cols * rows);
  for (let i = 0; i < chars.length; i++) {
    chars[i] = planeChar(i, { palette });
    for (let k = 0; k < 64; k++)
      pixels[i * 64 + k] = color((i % cols) * 8 + (k & 7), Math.floor(i / cols) * 8 + (k >> 3));
  }
  return { map: { width: cols, height: rows, size: 8, chars }, cells: { colors, pixels } };
}
const palette = (n, list) =>
  list.forEach(([r, g, b], i) => (unit.colors[n * 16 + 1 + i] = quadColor(r, g, b) & 0x7fff));

// The floor: paved squares with joints, in two tones.
palette(0, [
  [176, 120, 72],
  [136, 88, 64],
  [80, 48, 48],
  [208, 160, 96],
]);
const floor = plane(128, 128, 16, 0, (x, y) => {
  if (x % 32 < 2 || y % 32 < 2) return 3;
  if (x % 32 < 4 || y % 32 < 4) return 4;
  return ((x >> 5) + (y >> 5)) & 1 ? 1 : 2;
});
unit.setRotation(0, {
  ...floor,
  priority: 1,
  ...perspectivePlane(
    { x: 70 * PLANE_ONE, y: 0, angle: 220, height: 40, focal: 220, horizon: HORIZON },
    W,
    H,
  ),
});

// Hills: two ridges made of triangle waves, moved by a different amount near the ground.
palette(1, [
  [72, 56, 104],
  [48, 40, 80],
]);
const wave = (x, n) => Math.abs((x % n) - n / 2);
const hills = plane(512, 128, 16, 1, (x, y) => {
  if (y > 104 - wave(x, 128) / 2 - wave(x + 20, 64) / 4) return 2;
  return y > 92 - wave(x + 60, 256) / 2 - wave(x, 32) / 4 ? 1 : 0;
});
unit.setScroll(1, {
  ...hills,
  priority: 2,
  scrollY: 128 - HORIZON - 1,
  window: { w0: 'inside' },
});

// Mist over the ground: stripes, mixed with what is behind, bent row by row.
palette(2, [[232, 216, 224]]);
const mist = plane(256, 256, 16, 2, (x, y) =>
  y % 64 < 10 - (wave(x, 128) >> 3) + (wave(x, 64) >> 3) ? 1 : 0,
);
unit.setScroll(0, {
  ...mist,
  priority: 5,
  mix: 17,
  lineX: Array.from({ length: H }, (_, y) => wave(y * 3, 64)),
  scrollY: 24,
});
// Below the horizon there are no hills.
unit.setWindow(0, { left: 0, right: W - 1, top: HORIZON + 1, bottom: H - 1 });
unit.back = Array.from({ length: H }, (_, y) => {
  const t = Math.min(HORIZON, y);
  return quadColor(64 + t, 72 + (t >> 1), 152 + (t >> 2)) & 0x7fff;
});

// A crate of three quads, lit by gouraud, over its meshed shadow.
const chip = new QuadProcessor(W, H);
const wood = {
  w: 32,
  h: 32,
  texels: Uint16Array.from({ length: 1024 }, (_, i) => {
    const x = i & 31,
      y = i >> 5;
    const edge = x < 3 || y < 3 || x > 28 || y > 28 || Math.abs(x - y) < 2;
    if (edge) return quadColor(216, 168, 88);
    return y % 8 === 0 ? quadColor(96, 56, 32) : quadColor(160, 104, 56);
  }),
};
const dark = quadColor(24, 8, 24);
const P = (x, y) => ({ x, y });
const light = (a, b, c, d) => ({ gouraud: [a, b, c, d].map((v) => [v, v, v]) });

// A pillar in 16 colors of the color memory, with its own priority in front of the mist.
palette(3, [
  [64, 56, 72],
  [104, 96, 112],
  [144, 136, 144],
  [192, 184, 176],
]);
const stone = {
  w: 32,
  h: 96,
  colors: 16,
  texels: Uint8Array.from({ length: 32 * 96 }, (_, i) => {
    const x = i & 31,
      y = i >> 5;
    const wide = y < 10 || y > 85;
    if (!wide && (x < 4 || x > 27)) return 0;
    if (y === 9 || y === 86 || (!wide && y % 19 === 0)) return 1;
    return Math.max(1, 4 - Math.floor(Math.abs(x - 10) / 5));
  }),
};
chip.vram.load(wood);
chip.vram.load(stone);
chip.begin();
chip.polygon(dark, [P(116, 184), P(176, 168), P(250, 182), P(190, 206)], { mesh: true });
chip.quad(wood, [P(112, 126), P(160, 138), P(160, 196), P(114, 178)], light(18, 16, 8, 10));
chip.quad(wood, [P(160, 138), P(206, 124), P(204, 176), P(160, 196)], light(24, 20, 12, 16));
chip.quad(wood, [P(112, 126), P(158, 114), P(206, 124), P(160, 138)], light(20, 26, 24, 20));
chip.polygon(dark, [P(38, 204), P(70, 204), P(124, 190), P(98, 188)], { mesh: true });
chip.scaled(stone, P(34, 88), P(73, 207), { bank: paletteCode(48, { priority: 1 }) });
chip.end();
unit.setSprites({ priority: [4, 6, 4, 4] });

const file = process.argv[2] ?? 'docs/media/quad-planes.png';
fs.writeFileSync(file, encodePng({ rgba: unit.render(chip.shown), w: W, h: H }, 2));
console.log(`${file}: ${W * 2}x${H * 2}`);
