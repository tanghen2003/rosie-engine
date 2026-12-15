// The time quads take: whole textures drawn forward (quad) against the same corners as two
// affine triangles (poly). Not part of `npm test`.
// Usage: npx tsc -b && node bench/quad.mjs
import { SpriteBuffer, quad } from '@rosie-engine/quad';
import { Framebuffer15, directTexture, quad2d } from '@rosie-engine/poly';

const QUADS = 1000,
  SIZE = 24,
  FRAMES = 200;
let seed = 12345;
const rand = (n) => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % n;
};
const texels = Uint16Array.from({ length: 1024 }, (_, i) => 0x8000 | (i * 977));
const tex = { w: 32, h: 32, texels };
const bankTex = { w: 32, h: 32, texels: Uint8Array.from(texels, (c) => c & 15), colors: 16 };
const polyTex = directTexture(
  32,
  32,
  texels.map((c) => (c & 0x7fff) | 1),
);
const shade = () => [rand(32), rand(32), rand(32)];
// Around 24 x 24 pixels each, every corner moved by up to 4, all on the picture.
const scene = Array.from({ length: QUADS }, () => {
  const x = 4 + rand(320 - SIZE - 8),
    y = 4 + rand(224 - SIZE - 8);
  const corners = [
    [0, 0],
    [SIZE, 0],
    [SIZE, SIZE],
    [0, SIZE],
  ].map(([dx, dy]) => ({ x: x + dx + rand(9) - 4, y: y + dy + rand(9) - 4 }));
  return { corners, gouraud: [shade(), shade(), shade(), shade()] };
});
const uv = [
  [0, 0],
  [32, 0],
  [32, 32],
  [0, 32],
];
const polyScene = scene.map(({ corners, gouraud }) =>
  corners.map((p, i) => {
    const [r, g, b] = gouraud[i].map((v) => v * 8);
    // Written out: a spread object is slow to read, and would time that instead.
    return { x: p.x, y: p.y, u: uv[i][0], v: uv[i][1], r, g, b, fr: 0, fg: 0, fb: 0 };
  }),
);

const fb = new SpriteBuffer(320, 224),
  pfb = new Framebuffer15(320, 224);
const draw = (o) => () => scene.forEach((q) => quad(fb, tex, q.corners, o(q)));
const cases = {
  'poly, two triangles': () => polyScene.forEach((q) => quad2d(pfb, q, 'texture', polyTex)),
  'poly, shaded': () => polyScene.forEach((q) => quad2d(pfb, q, 'texture-shaded', polyTex)),
  quad: draw(() => ({})),
  'quad, 16-color bank': () => scene.forEach((q) => quad(fb, bankTex, q.corners, { bank: 64 })),
  'quad, blend': draw(() => ({ calc: 'blend' })),
  'quad, gouraud': draw((q) => ({ gouraud: q.gouraud })),
  'quad, mesh': draw(() => ({ mesh: true })),
};
console.log(`${QUADS} quads of about ${SIZE}x${SIZE}, median ms of ${FRAMES} frames`);
for (const [name, fn] of Object.entries(cases)) {
  const times = [];
  for (let i = 0; i < FRAMES + 50; i++) {
    const t = performance.now();
    fn();
    if (i >= 50) times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  console.log(`${name.padEnd(22)}${times[FRAMES >> 1].toFixed(2)}`);
}
