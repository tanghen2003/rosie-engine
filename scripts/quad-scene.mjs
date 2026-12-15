// Draws docs/media/quad-scene.png: a 3D scene of quads on a rotation plane seen by the same
// camera, all made up here by code. Every face is one command with a whole texture.
//
//   npx tsc -b && node scripts/quad-scene.mjs [out.png]
import fs from 'node:fs';
import {
  Camera,
  Group,
  Scene,
  boxGeometry,
  cylinderGeometry,
  planeGeometry,
  polyTexture,
  sphereGeometry,
} from '@rosie-engine/poly';
import {
  PlaneUnit,
  QuadMesh,
  QuadProcessor,
  QuadRenderer,
  QuadSprite,
  bakeTextures,
  floorPlane,
  loadTextures,
  planeChar,
  quadColor,
} from '@rosie-engine/quad';
import { encodePng } from './media/encode.mjs';

const W = 320,
  H = 224;
const picture = (w, h, color) => ({
  w,
  h,
  texels: Uint16Array.from({ length: w * h }, (_, i) => {
    const c = color(i % w, Math.floor(i / w));
    return c ? quadColor(...c) : 0;
  }),
});
// The same small unevenness everywhere, so that stone is not flat.
const grain = (x, y) => ((x * 7 + y * 13 + ((x * y) >> 2)) % 5) * 4;
const place = (o, x, y, z, turn = 0) => {
  o.position.set(x, y, z);
  o.rotation.y = turn;
  return o;
};

const brick = picture(32, 32, (x, y) => {
  const row = y >> 3;
  if (y % 8 === 7 || (x + (row & 1) * 8) % 16 === 15) return [72, 64, 72];
  const g = grain(x >> 1, y);
  return [136 + g, 120 + g, 112 + g];
});
const tile = picture(32, 32, (x, y) => {
  const edge = Math.min(x, y, 31 - x, 31 - y);
  if (edge === 0) return [72, 56, 56];
  if (edge === 4) return [216, 176, 96];
  const g = grain(x, y >> 1);
  return [128 + g, 96 + g, 88 + g];
});
// Leaves in a round crown over a trunk.
const tree = picture(32, 48, (x, y) => {
  const dx = x - 16,
    dy = y - 16;
  const r = dx * dx + dy * dy + ((x * 5 + y * 3) % 7) * 8;
  if (r < 220) {
    const g = 16 * ((x * 3 + y * 5) % 4) - dy * 2;
    return [32 + (g >> 1), 92 + g, 48 + (g >> 1)];
  }
  return y > 24 && Math.abs(dx) < 3 ? [104, 64, 40] : null;
});
// Stone with grooves for the columns and rings for the ball, mapped by coordinates and cut up.
const ramp = Array.from({ length: 15 }, (_, i) => [80 + i * 11, 72 + i * 11, 72 + i * 10]);
const fluted = polyTexture(
  64,
  64,
  Uint8Array.from({ length: 4096 }, (_, i) => {
    const x = i & 63,
      y = i >> 6;
    if (y < 4 || y > 59) return 13 + (y & 1);
    return 5 + Math.abs((x % 8) - 4) * 2;
  }),
  ramp,
);
const gold = polyTexture(
  64,
  64,
  Uint8Array.from({ length: 4096 }, (_, i) => ((i >> 6) % 16 < 3 ? 2 : 9 + ((i >> 2) & 1))),
  ramp.map(([r, g, b]) => [Math.min(255, r + 40), g, b >> 1]),
);
const mapped = (geometry, map, material) =>
  new QuadMesh(geometry, bakeTextures(geometry, map).textures, material);
const shadow = (w, d) =>
  new QuadMesh(planeGeometry(w, d), null, {
    color: [24, 16, 40],
    lit: false,
    mesh: true,
    ground: true,
  });

const scene = new Scene();
scene.ambient = [72, 72, 96];
scene.lights = [
  { direction: [-3, -3, -2], color: [104, 92, 60] },
  { direction: [3, -1, -1], color: [0, 8, 32] },
];
const shrine = new Group();
for (const [size, y] of [
  [280, 0],
  [240, -20],
])
  for (const [x, z] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    // Only the sides that show: with no depth buffer, a hidden one can cover what it is behind.
    const sides = ['top', z < 0 ? 'south' : 'north', x < 0 ? 'west' : 'east'];
    const step = new QuadMesh(
      boxGeometry(size / 2, 20, size / 2, { sides }),
      [tile, brick, brick],
      {
        // Under everything else, so drawn before it.
        ground: y === 0,
      },
    );
    shrine.add(place(step, (x * size) / 4, y, (z * size) / 4));
  }
for (const [x, z] of [
  [-92, -92],
  [92, -92],
  [-92, 92],
  [92, 92],
])
  shrine.add(
    place(mapped(cylinderGeometry(15, 120, 8), fluted), x, -40, z),
    place(new QuadMesh(boxGeometry(40, 14, 40), brick), x, -160, z),
  );
shrine.add(
  place(new QuadMesh(boxGeometry(56, 36, 56), brick), 0, -40, 0, 512),
  place(mapped(sphereGeometry(34, 12, 8), gold), 0, -110, 0),
);
scene.add(
  place(shadow(330, 310), 24, 0, 14),
  shrine,
  ...[
    [-270, 60],
    [-210, 260],
    [250, 190],
    [300, -60],
  ].flatMap(([x, z]) => [
    place(shadow(60, 30), x + 12, 0, z),
    place(new QuadSprite(tree, 96, 144), x, 0, z),
  ]),
);

// Grass, in four tones by a checkerboard of tufts, with a paved path to the shrine.
const unit = new PlaneUnit(W, H);
[
  [88, 136, 72],
  [72, 120, 64],
  [104, 148, 80],
  [168, 148, 112],
  [128, 108, 88],
].forEach((c, i) => (unit.colors[1 + i] = quadColor(...c) & 0x7fff));
const SIDE = 64;
const map = {
  width: SIDE,
  height: SIDE,
  size: 8,
  chars: Uint32Array.from({ length: SIDE * SIDE }, (_, i) => {
    const x = i % SIDE,
      y = Math.floor(i / SIDE);
    const path = (x < 2 || x >= SIDE - 2) && y < 40;
    return planeChar(path ? 2 : (x ^ y) & 1);
  }),
};
const cells = {
  colors: 16,
  pixels: Uint8Array.from({ length: 64 * 3 }, (_, i) => {
    const x = i & 7,
      y = (i >> 3) & 7;
    if (i >= 128) return x === 7 || y === 7 ? 5 : 4;
    return (x * 3 + y * 5 + (i >> 6)) % 7 === 0 ? 3 : i < 64 ? 1 : 2;
  }),
};

const camera = new Camera({ focal: 300 }).orbit(0, -70, 0, 640, 215, 330);
unit.setRotation(0, { map, cells, priority: 1, ...floorPlane(camera, W, H, { unit: 2 }) });
unit.back = Array.from({ length: H }, (_, y) => {
  const t = Math.min(y, 80);
  return quadColor(88 + t * 2, 136 + t, 216) & 0x7fff;
});

const chip = new QuadProcessor(W, H);
loadTextures(chip.vram, scene);
const renderer = new QuadRenderer();
chip.begin();
renderer.render(scene, camera, chip);
chip.end();

const file = process.argv[2] ?? 'docs/media/quad-scene.png';
fs.writeFileSync(file, encodePng({ rgba: unit.render(chip.shown), w: W, h: H }, 2));
console.log(
  `${file}: ${W * 2}x${H * 2}, ${chip.commands} commands, ${chip.vram.used - chip.vram.reserved} bytes of textures`,
);
