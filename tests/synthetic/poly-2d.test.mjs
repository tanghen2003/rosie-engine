// poly (experimental) 2D of the 32-bit era: line strips with joints drawn once, four-cornered
// shapes in any triangle mode, semi-transparent rectangles and the unclipped fill, tile
// backgrounds drawn as one sprite per tile, and 2D drawing sorted among the 3D faces.
// Synthetic data only.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import {
  Framebuffer15,
  HardwareCheck,
  rgb15,
  triangle,
  line,
  polyline,
  quad2d,
  polyTexture,
  TileLayer2d,
  TILE2D_FLIP_X,
  TILE2D_FLIP_Y,
  Mesh,
  Scene,
  Camera,
  PolyRenderer,
  boxGeometry,
} from '@rosie-engine/poly';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (fn, re) => (assert.throws(fn, re), checks++);
const hash = (fb) => fnv32(new Uint8Array(fb.pixels.buffer));
const px = (fb, x, y) => fb.pixels[y * fb.width + x];
const vx = (x, y, r = 128, g = 128, b = 128, u = 0, v = 0) => ({ x, y, r, g, b, u, v });

// --- polyline ---
{
  // An added strip on black: every pixel it touches is mixed exactly once.
  const fb = new Framebuffer15(32, 32);
  const pts = [
    [2, 2],
    [20, 2],
    [20, 20],
    [5, 28],
  ];
  polyline(fb, pts, [8, 8, 8], 'add');
  const one = rgb15(8, 8, 8);
  ok(fb.pixels.every((p) => p === 0 || p === one));
  eq(px(fb, 20, 2), one); // a joint
  eq(fb.pixels.filter((p) => p).length, 19 + 18 + 15); // shared joints counted once
  // Two points are one line.
  const a = new Framebuffer15(32, 32),
    b = new Framebuffer15(32, 32);
  polyline(a, [pts[0], pts[2]], [255, 0, 0]);
  line(b, 2, 2, 20, 20, [255, 0, 0]);
  eq(hash(a), hash(b));
  // A color per point blends along each line, the same as the lines drawn one by one.
  const cs = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 255],
  ];
  const c = new Framebuffer15(32, 32),
    d = new Framebuffer15(32, 32);
  polyline(c, pts, cs);
  for (let i = 0; i < 3; i++) line(d, ...pts[i], ...pts[i + 1], cs[i], cs[i + 1]);
  eq(hash(c), hash(d)); // opaque: drawing a joint twice changes nothing
  throws(() => polyline(c, pts, cs.slice(1)), /3 colors for 4 points/);
  // One primitive per line for the hardware check, joints not refilled.
  const check = new HardwareCheck({});
  check.begin(new Framebuffer15(32, 32));
  polyline(new Framebuffer15(32, 32), pts, [1, 1, 1]);
  const fb2 = new Framebuffer15(32, 32);
  check.begin(fb2);
  polyline(fb2, pts, [1, 1, 1]);
  check.end();
  eq(check.meter.primitives, 3);
  eq(check.meter.pixels[0], 19 + 18 + 15);
}

// --- quad2d ---
{
  const q = [vx(4, 2, 255, 0, 0), vx(28, 6, 0, 255, 0), vx(26, 30, 0, 0, 255), vx(2, 22)];
  const a = new Framebuffer15(32, 32),
    b = new Framebuffer15(32, 32),
    c = new Framebuffer15(32, 32),
    d = new Framebuffer15(32, 32);
  quad2d(a, q, 'gouraud');
  triangle(b, 'gouraud', q[0], q[1], q[2]);
  triangle(b, 'gouraud', q[0], q[2], q[3]);
  eq(hash(a), hash(b));
  quad2d(c, q, 'gouraud', undefined, undefined, 'hardware');
  triangle(d, 'gouraud', q[0], q[1], q[3]);
  triangle(d, 'gouraud', q[1], q[3], q[2]);
  eq(hash(c), hash(d));
  ok(hash(a) !== hash(c)); // the other diagonal blends differently
  throws(() => quad2d(a, q.slice(1), 'flat'), /3 corners/);
}

// --- rect with semi, and the unclipped fill ---
{
  const fb = new Framebuffer15(8, 8);
  fb.clear(rgb15(80, 80, 80));
  fb.rect(0, 0, 4, 4, rgb15(16, 16, 16), 'add');
  eq(px(fb, 0, 0), rgb15(96, 96, 96));
  eq(px(fb, 4, 4), rgb15(80, 80, 80));
  fb.rect(0, 0, 2, 2, 0, 'blend');
  eq(px(fb, 1, 1), rgb15(48, 48, 48));
  throws(() => fb.rect(0, 0, 1, 1, 0, 'glow'), /semi mode glow/);
  // fill ignores the clip rectangle (and leaves it as it was); rect keeps to it.
  fb.setClip(2, 2, 2, 2);
  fb.rect(0, 0, 8, 8, 7);
  eq([px(fb, 0, 0), px(fb, 2, 2)], [rgb15(48, 48, 48), 7]);
  fb.fill(0, 0, 8, 8, 9);
  eq([px(fb, 0, 0), px(fb, 7, 7)], [9, 9]);
  eq([fb.cx0, fb.cy0, fb.cx1, fb.cy1], [2, 2, 4, 4]);
  // A semi rectangle is semi fill for the check, and does not replace the picture.
  const check = new HardwareCheck({ keptPicture: { mode: 'check' } });
  const g = new Framebuffer15(8, 8);
  check.begin(g);
  g.rect(0, 0, 8, 8, 1, 'blend');
  eq(check.end()[0].rule, 'keptPicture');
  eq(check.meter.pixels, [0, 0, 64, 0]);
}

// --- TileLayer2d ---
{
  // A 32 x 16 atlas of 8-pixel tiles: tile n is filled with color index n + 1 (tile 0's
  // texels are color 1 too, but tile 0 is never drawn); tile 1 has a marked corner.
  const texels = new Uint8Array(32 * 16);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 32; x++) texels[y * 32 + x] = 1 + (y >> 3) * 4 + (x >> 3);
  texels[0 * 32 + 8] = 9; // tile 1, texel (0, 0)
  const colors = Array.from({ length: 9 }, (_, i) => [i * 24 + 8, 0, 0]);
  const atlas = polyTexture(32, 16, texels, colors);
  const ink = (i) => rgb15(i * 24 + 8, 0, 0);
  const layer = new TileLayer2d(atlas, 8, 4, 2);
  eq(layer.tileCount, 8);
  layer.set(0, 0, 1);
  layer.set(1, 0, 2);
  layer.set(2, 1, 7 | TILE2D_FLIP_X);
  eq(layer.get(2, 1), 7 | TILE2D_FLIP_X);
  // Off the map is empty, not a neighbouring row's cell.
  eq([layer.get(-1, 1), layer.get(4, 0), layer.get(0, -1), layer.get(0, 2)], [0, 0, 0, 0]);
  throws(() => layer.set(4, 0, 1), /cell 4,0 is off the map/);
  throws(() => layer.set(0, 0, 8), /tile 8: the atlas has 8/);
  throws(() => new TileLayer2d(atlas, 0, 4, 2), /tile size 0/);
  throws(() => new TileLayer2d(atlas, 8, 0, 2), /tile map 0x2/);

  const fb = new Framebuffer15(16, 8);
  // Scrolled 4 pixels right: tile 1's right half, all of tile 2, the left half of the empty
  // cell; tile 1's marked texel (0, 0) is off the picture.
  eq(layer.draw(fb, 4, 0), 2);
  eq(
    [px(fb, 0, 0), px(fb, 3, 0), px(fb, 4, 0), px(fb, 11, 0), px(fb, 12, 0)],
    [ink(1), ink(1), ink(2), ink(2), 0],
  );
  const at0 = new Framebuffer15(16, 8);
  layer.draw(at0, 0, 0);
  eq(px(at0, 0, 0), ink(8)); // the marked texel
  // Wrapping: scrolled one whole map left, the same picture; without wrap, empty.
  const wrapped = new Framebuffer15(16, 8);
  layer.draw(wrapped, -32, -16);
  eq(hash(wrapped), hash(at0));
  layer.wrap = false;
  const none = new Framebuffer15(16, 8);
  eq(layer.draw(none, -32, 0), 0);
  ok(none.pixels.every((p) => p === 0));
  layer.wrap = true;
  // Flips: tile 1 flipped across puts its marked texel on the right.
  layer.set(0, 0, 1 | TILE2D_FLIP_X);
  const flipped = new Framebuffer15(16, 8);
  layer.draw(flipped, 0, 0);
  eq([px(flipped, 0, 0), px(flipped, 7, 0)], [ink(1), ink(8)]);
  layer.set(0, 0, 1 | TILE2D_FLIP_Y);
  layer.draw(flipped, 0, 0);
  eq([px(flipped, 0, 0), px(flipped, 0, 7)], [ink(1), ink(8)]);
  // Within a clip rectangle: the scroll is at its corner, and one sprite per tile counts.
  const big = new Framebuffer15(64, 64);
  big.setClip(8, 8, 32, 16);
  const check = new HardwareCheck({});
  check.begin(big);
  const n = layer.draw(big, 0, 0);
  check.end();
  eq(n, 3); // 4 x 2 cells visible: the whole map, 3 of them not empty
  eq(check.meter.primitives, n);
  eq(px(big, 16, 8), ink(2));
  eq(px(big, 0, 0), 0);
  // A semi-transparent layer mixes its marked texels; tile 0 stays empty.
  const glassAtlas = polyTexture(16, 8, new Uint8Array(128).fill(1), [[64, 64, 64]], {
    semi: 'all',
  });
  const glass = new TileLayer2d(glassAtlas, 8, 2, 1, { semi: 'add' });
  glass.set(1, 0, 1);
  const lit = new Framebuffer15(16, 8);
  lit.clear(rgb15(64, 0, 0));
  eq(glass.draw(lit, 0, 0), 1);
  eq([px(lit, 0, 0), px(lit, 8, 0)], [rgb15(64, 0, 0), rgb15(128, 64, 64)]);
}

// --- drawAt: 2D in the ordering table ---
{
  const scene = new Scene();
  scene.background = 0;
  const near = new Mesh(boxGeometry(40, 40, 40, { origin: 'center' }), {
    color: [0, 255, 0],
    lit: false,
  });
  near.position.set(0, 0, 300);
  const far = new Mesh(boxGeometry(800, 800, 40, { origin: 'center' }), {
    color: [0, 0, 255],
    lit: false,
  });
  far.position.set(0, 0, 900);
  scene.add(near, far);
  const camera = new Camera().lookAt(0, 0, 1000);
  camera.position.set(0, 0, 0);
  const r = new PolyRenderer();
  const red = rgb15(255, 0, 0);
  const fb = new Framebuffer15(64, 64);
  r.setCamera(camera, 64, 64);
  const mid = r.project(0, 0, 600).z;
  eq(mid, 600);
  r.drawAt(mid, (f) => f.rect(0, 0, 64, 64, red));
  r.render(scene, camera, fb);
  eq(px(fb, 32, 32), rgb15(0, 255, 0)); // the near box covers the rectangle
  eq(px(fb, 5, 5), red); // the rectangle covers the far box
  // Behind everything: the boxes cover it.
  r.drawAt(5000, (f) => f.rect(0, 0, 64, 64, red));
  r.render(scene, camera, fb);
  eq([px(fb, 32, 32), px(fb, 5, 5)], [rgb15(0, 255, 0), rgb15(0, 0, 255)]);
  // The queue empties with each render.
  r.render(scene, camera, fb);
  ok(!fb.pixels.includes(red));
  // A frame that queues but skips its render can drop the queue.
  r.drawAt(mid, (f) => f.rect(0, 0, 64, 64, red));
  r.clearQueue();
  r.render(scene, camera, fb);
  ok(!fb.pixels.includes(red));
  throws(() => r.drawAt(1.5, () => {}), /depth 1.5/);
}

console.log(`PASS poly-2d (${checks} checks)`);
