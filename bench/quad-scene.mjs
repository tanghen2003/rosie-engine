// The time a 3D scene takes: the same shapes, lights and camera drawn as quads (quad) and as
// affine triangles (poly), and with every face behind the camera, which leaves
// turning their corners and testing them.
// Not part of `npm test`.
// Usage: npx tsc -b && node bench/quad-scene.mjs
import {
  Camera,
  Framebuffer15,
  Mesh,
  PolyRenderer,
  Scene,
  directTexture,
  sphereGeometry,
} from '@rosie-engine/poly';
import { QuadMesh, QuadProcessor, QuadRenderer, loadTextures } from '@rosie-engine/quad';

const FRAMES = 200;
const texels = Uint16Array.from({ length: 256 }, (_, i) => 0x8000 | (i * 977));
const tex = { w: 16, h: 16, texels };
const map = directTexture(
  16,
  16,
  texels.map((c) => (c & 0x7fff) | 1),
);
// 12 balls of 160 faces, about half of them facing the camera.
const scene = (ball) => {
  const s = new Scene();
  s.ambient = [60, 60, 80];
  s.lights = [{ direction: [-1, -2, -1], color: [120, 110, 90] }];
  for (let i = 0; i < 12; i++) {
    const b = ball(sphereGeometry(70, 16, 10, { uvScale: 16 }));
    b.position.set((i % 4) * 160 - 240, -80, Math.floor(i / 4) * 160 - 160);
    s.add(b);
  }
  return s;
};
const quads = scene((g) => new QuadMesh(g, tex)),
  triangles = scene((g) => new Mesh(g, { map }));
const camera = new Camera({ focal: 280 }).orbit(0, -60, 0, 620, 300, 200);
const chip = new QuadProcessor(320, 224, 4096),
  fb = new Framebuffer15(320, 224);
loadTextures(chip.vram, quads);
const quadRenderer = new QuadRenderer(),
  polyRenderer = new PolyRenderer();
const away = new Camera({ focal: 280 });
away.position.set(0, -60, 5000);
away.lookAt(0, -60, 9000);
const frame = (cam) => () => {
  chip.begin();
  quadRenderer.render(quads, cam, chip);
  chip.end();
};
const cases = {
  'poly, lit textures': () => polyRenderer.render(triangles, camera, fb),
  'quad, lit textures': frame(camera),
  'quad, looking away': frame(away),
};
for (const [name, fn] of Object.entries(cases)) {
  const times = [];
  for (let i = 0; i < FRAMES + 50; i++) {
    const t = performance.now();
    fn();
    if (i >= 50) times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  const r = name.startsWith('poly') ? polyRenderer : quadRenderer;
  console.log(
    `${name.padEnd(22)}${times[FRAMES >> 1].toFixed(2)} ms, ${r.drawn} of ${r.faces} faces`,
  );
}
