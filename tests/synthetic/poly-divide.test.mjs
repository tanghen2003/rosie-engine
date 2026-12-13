// poly (experimental) table divide: the era's geometry coprocessor divided by a reciprocal
// from a small table, refined twice. divideTable stays within a couple of units of the
// exact 1.16 quotient, saturates when a point is nearer than half the focal length, and
// RendererOptions.divide 'table' moves corners by at most a pixel at ordinary depths.
// Synthetic data only.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import {
  divideTable,
  DIVIDE_MAX,
  Framebuffer15,
  Mesh,
  Scene,
  Camera,
  PolyRenderer,
  boxGeometry,
  rgb15,
} from '@rosie-engine/poly';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (fn, re) => (assert.throws(fn, re), checks++);

// Exact quotients and the table's, over a sweep of depths and focal lengths.
eq(divideTable(256, 256), 65536);
eq(divideTable(0, 1000), 0);
let worst = 0;
for (let z = 1; z <= 65535; z += 37)
  for (const h of [1, 100, 256, 300, 512, 1000, 4096]) {
    if (h >= 2 * z) {
      eq(divideTable(h, z), DIVIDE_MAX);
      continue;
    }
    const exact = Math.round((h * 65536) / z),
      got = divideTable(h, z);
    worst = Math.max(worst, Math.abs(got - exact));
  }
ok(worst > 0 && worst <= 2, `worst difference ${worst} units`);
// Saturation: nearer than half the focal length, the quotient stops just under 2.0.
eq(divideTable(256, 128), DIVIDE_MAX);
eq(divideTable(256, 64), DIVIDE_MAX);
ok(divideTable(256, 129) < DIVIDE_MAX);
// Depths beyond the register's 16 bits count as 65535.
eq(divideTable(256, 100000), divideTable(256, 65535));

// The renderer: 'exact' is the default; 'table' moves some corners by a pixel.
const scene = new Scene();
scene.background = rgb15(0, 0, 40);
for (let i = 0; i < 9; i++) {
  const m = new Mesh(boxGeometry(70, 70, 70), { color: [200, 120 + i * 10, 60] });
  m.position.set(((i % 3) - 1) * 150, 0, Math.trunc(i / 3) * 160);
  m.rotation.y = i * 411;
  scene.add(m);
}
const cam = new Camera();
cam.orbit(0, 0, 150, 600, 250, 300);
const draw = (o) => {
  const fb = new Framebuffer15(320, 240),
    r = new PolyRenderer(o);
  r.render(scene, cam, fb);
  return { fb, r };
};
const exact = draw({}),
  same = draw({ divide: 'exact' }),
  table = draw({ divide: 'table' });
eq(exact.r.divide, 'exact');
eq(fnv32(new Uint8Array(same.fb.pixels.buffer)), fnv32(new Uint8Array(exact.fb.pixels.buffer)));
let moved = 0;
for (let i = 0; i < exact.fb.pixels.length; i++)
  if (exact.fb.pixels[i] !== table.fb.pixels[i]) moved++;
ok(moved > 0 && moved < exact.fb.pixels.length / 20, `${moved} pixels differ`);
// Corners move by at most a pixel at ordinary depths.
const r = new PolyRenderer({ divide: 'table' }),
  e = new PolyRenderer();
r.setCamera(cam, 320, 240);
e.setCamera(cam, 320, 240);
for (let x = -300; x <= 300; x += 50)
  for (let z = 0; z <= 400; z += 50) {
    const a = r.project(x, 20, z),
      b = e.project(x, 20, z);
    if (b.z < 0) continue;
    ok(Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1, `${x},${z}`);
  }
throws(() => new PolyRenderer({ divide: 'fast' }), /divide fast/);
console.log(`PASS poly-divide (${checks} checks)`);
