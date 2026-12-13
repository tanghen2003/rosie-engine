// poly (experimental) tools the demos asked for: the fuller 3x5 font, dimming a rectangle,
// resetting the counts, silhouette and transformed sprites, all-semi textures, fog-free
// materials, mirrored figures, the renderer's skip counts and its changeable options, and
// keyframe clips that remember their objects, and the smooth stroke font. Also core's
// seeded generator.
// Synthetic data only.
import assert from 'node:assert/strict';
import { fnv32, seedRandom, nextRandom, randomBelow } from '@rosie-engine/core';
import {
  ONE,
  Framebuffer15,
  rgb15,
  blend15,
  polyTexture,
  directTexture,
  semiTexture,
  sprite,
  transformSprite,
  PixelFont,
  FONT_3X5,
  Mesh,
  Group,
  Billboard,
  boxGeometry,
  planeGeometry,
  Scene,
  Camera,
  PolyRenderer,
  AnimationClip,
  VectorFont,
  SANS_STROKES,
  strokeArc,
} from '@rosie-engine/poly';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (fn, re) => (assert.throws(fn, re), checks++);
const count = (fb, c) => fb.pixels.reduce((n, p) => n + (p === c ? 1 : 0), 0);
const BLACK = rgb15(0, 0, 0) | 0; // 0
const W = rgb15(248, 248, 248);
const GREY = rgb15(128, 128, 128);

// --- seeded random (core) ---
ok(seedRandom(0) > 0, 'seed 0 still gives a working state');
eq(seedRandom(7), seedRandom(7));
ok(seedRandom(1) !== seedRandom(2), 'seeds differ');
eq(nextRandom(1), 270369); // xorshift32 13/17/5 from 1
eq(nextRandom(0), 1, 'a zero state recovers');
{
  const s = { rng: seedRandom(3) },
    seen = new Set();
  for (let i = 0; i < 600; i++) seen.add(randomBelow(s, 'rng', 6));
  eq([...seen].sort(), [0, 1, 2, 3, 4, 5], 'only 0 .. 5, and every one comes up');
  const t = { rng: seedRandom(3) };
  const a = [1, 2, 3].map(() => randomBelow(t, 'rng', 1000));
  const u = { rng: seedRandom(3) };
  eq(
    [1, 2, 3].map(() => randomBelow(u, 'rng', 1000)),
    a,
    'the same seed draws the same numbers',
  );
  throws(() => randomBelow(t, 'rng', 0), /random range 0/);
  throws(() => randomBelow(t, 'rng', 2.5), /random range/);
}

// --- the 3x5 font's punctuation ---
for (const c of '?,\'"/+=()<>%_*#') ok(c in FONT_3X5, `glyph ${c}`);
{
  const font = new PixelFont(),
    page = new Framebuffer15(8, 8);
  page.clear(BLACK);
  font.draw(page, '?', 0, 0, { scale: 1, color: W, shadow: null });
  eq(count(page, W), 5);
  page.clear(BLACK);
  font.draw(page, '=', 0, 0, { scale: 1, color: W, shadow: null });
  eq([page.pixels[8], page.pixels[16], page.pixels[24], count(page, W)], [W, BLACK, W, 6]);
}

// --- dim a rectangle, reset the counts ---
{
  const fb = new Framebuffer15(8, 8);
  fb.clear(W);
  fb.dim(2, 2, 3, 3);
  const half = (W >> 1) & 0x3def;
  eq([count(fb, half), fb.pixels[2 * 8 + 2], fb.pixels[0]], [9, half, W]);
  fb.setClip(0, 0, 3, 8);
  fb.clear(W);
  fb.dim(); // the whole picture, but only inside the clip
  eq([count(fb, half), fb.pixels[3]], [24, W]);
  fb.resetClip();
  fb.dim(6, 6, 9, 9); // past the edge: clipped
  eq(fb.pixels[63], half);
  fb.dim();
  eq(fb.pixels[63], (half >> 1) & 0x3def);
  fb.triangles = 5;
  fb.filled = 40;
  fb.resetCounts();
  eq([fb.triangles, fb.filled, fb.pixels[63] !== 0], [0, 0, true]);
}

// A 4x2 texture: a bar with a light left half (1) and a darker right half (2).
const bar = polyTexture(
  4,
  2,
  new Uint8Array([1, 1, 2, 2, 1, 1, 2, 2]),
  [
    [248, 0, 0],
    [0, 248, 0],
  ],
  { semi: [2] },
);
const RED = rgb15(248, 0, 0),
  GREEN = rgb15(248 & 0, 248, 0);

// --- silhouettes ---
{
  const fb = new Framebuffer15(8, 4);
  fb.clear(GREY);
  sprite(fb, bar, 1, 1, { fill: BLACK || 1 });
  eq([count(fb, 1), fb.pixels[1 * 8 + 1]], [8, 1]);
  fb.clear(GREY);
  sprite(fb, bar, 1, 1, { fill: rgb15(0, 0, 0), semi: 'blend' }); // every texel halves
  eq(count(fb, blend15(GREY, 0, 1)), 8);
  fb.clear(GREY);
  sprite(fb, bar, 1, 1, { semi: 'blend' }); // without fill only the marked texels mix
  eq([count(fb, RED), count(fb, blend15(GREY, GREEN, 1))], [4, 4]);
  throws(() => sprite(fb, bar, 0, 0, { semi: 'glow' }), /semi mode glow/);
}

// --- transformed sprites ---
{
  const fb = new Framebuffer15(16, 16),
    ref = new Framebuffer15(16, 16);
  fb.clear(BLACK);
  ref.clear(BLACK);
  transformSprite(fb, bar, 8, 8); // no turn, no scale: the plain sprite, centered
  sprite(ref, bar, 6, 7);
  eq(fb.pixels, ref.pixels, 'identity matches sprite');
  fb.clear(BLACK);
  transformSprite(fb, bar, 8, 8, { scaleX: 2 * ONE, scaleY: 2 * ONE });
  eq([count(fb, RED), count(fb, GREEN)], [16, 16], 'twice as big: four times the pixels');
  eq([fb.pixels[6 * 16 + 4], fb.pixels[6 * 16 + 11]], [RED, GREEN]);
  fb.clear(BLACK);
  transformSprite(fb, bar, 8, 8, { scaleX: -ONE });
  ref.clear(BLACK);
  sprite(ref, bar, 6, 7, { flipX: true });
  eq(fb.pixels, ref.pixels, 'a negative scale flips');
  fb.clear(BLACK);
  transformSprite(fb, bar, 8, 8, { angle: 1024 }); // a quarter turn clockwise: 2 wide, 4 tall
  const lit = [];
  fb.pixels.forEach((p, i) => p && lit.push([i % 16, i >> 4, p]));
  eq(lit.length, 8);
  eq(new Set(lit.map(([x]) => x)).size, 2, 'two columns');
  eq(new Set(lit.map(([, y]) => y)).size, 4, 'four rows');
  const top = Math.min(...lit.map(([, y]) => y));
  eq(
    lit.filter(([, y]) => y === top).map(([, , p]) => p),
    [RED, RED],
    'the left end turns to the top',
  );
  fb.clear(BLACK);
  transformSprite(fb, bar, 8, 8, { scaleX: 0 }); // nothing to draw
  eq(count(fb, BLACK), 256);
  transformSprite(fb, bar, 0, 0, { pivotX: 0, pivotY: 0, color: [64, 128, 128] });
  eq([fb.pixels[0], fb.pixels[16 + 3]], [rgb15(120, 0, 0), GREEN]);
  fb.setClip(0, 0, 2, 16);
  fb.clear(BLACK);
  transformSprite(fb, bar, 0, 0, { pivotX: 0, pivotY: 0, fill: W });
  eq(count(fb, W), 4, 'clipped');
  fb.resetClip();
  fb.clear(GREY);
  transformSprite(fb, bar, 2, 1, { pivotX: 0, pivotY: 0, semi: 'add', u: 2, w: 2 });
  eq(count(fb, blend15(GREY, GREEN, 2)), 4, 'part of the texture, mixed');
}

// --- all-semi textures ---
{
  const all = semiTexture(bar);
  eq([all.texels === bar.texels, all.clut[1] & 0x8000, all.clut[0]], [true, 0x8000, 0]);
  eq(bar.clut[1] & 0x8000, 0, 'the original keeps its table');
  const fb = new Framebuffer15(8, 4);
  fb.clear(GREY);
  sprite(fb, all, 0, 0, { semi: 'add' });
  eq([fb.pixels[0], fb.pixels[3]], [blend15(GREY, RED, 2), blend15(GREY, GREEN, 2)]);
  const direct = directTexture(2, 1, new Uint16Array([RED, 0]));
  const d2 = semiTexture(direct),
    d3 = semiTexture(direct);
  eq([d2.clut === d3.clut, d2.clut[RED], d2.clut[0]], [true, RED | 0x8000, 0]);
  fb.clear(GREY);
  sprite(fb, d2, 0, 0, { semi: 'blend' });
  eq([fb.pixels[0], fb.pixels[1]], [blend15(GREY, RED, 1), GREY]);
}

// A lit scene with fog, a camera 400 back.
const fogScene = () => {
  const scene = new Scene();
  scene.background = BLACK;
  scene.fog = { near: 100, far: 300, color: [0, 0, 0] };
  return scene;
};
const cam = () => {
  const c = new Camera();
  c.position.set(0, 0, -400);
  c.lookAt(0, 0, 0);
  return c;
};
const sign = polyTexture(2, 2, new Uint8Array([1, 1, 1, 1]), [[200, 200, 200]]);

// --- fog: false ---
{
  const fb = new Framebuffer15(32, 32),
    r = new PolyRenderer(),
    scene = fogScene();
  const bb = new Billboard(sign, 100, 100, {}, 'center');
  scene.add(bb);
  r.render(scene, cam(), fb);
  const fogged = fb.pixels[16 * 32 + 16];
  bb.material = { fog: false };
  r.render(scene, cam(), fb);
  eq(fb.pixels[16 * 32 + 16], sign.clut[1], 'a fog-free billboard keeps its color');
  ok(fogged !== sign.clut[1], 'the fogged one is darker');
  const box = new Mesh(boxGeometry(80, 80, 80), { color: [128, 128, 128] });
  box.position.y = 40; // the box stands on y = 0: center it on the eye line
  scene.remove(bb);
  scene.add(box);
  r.render(scene, cam(), fb);
  const dark = fb.pixels[16 * 32 + 16];
  box.material = { color: [128, 128, 128], fog: false };
  r.render(scene, cam(), fb);
  ok(fb.pixels[16 * 32 + 16] !== dark, 'a fog-free mesh is not fogged');
  eq(fb.pixels[16 * 32 + 16], rgb15(128, 128, 128));
}

// --- skip counts, mirrors, changeable options ---
{
  const fb = new Framebuffer15(64, 64),
    r = new PolyRenderer(),
    scene = new Scene();
  const box = new Mesh(boxGeometry(80, 80, 80), { color: [100, 100, 100] });
  box.position.y = 40;
  scene.add(box);
  r.render(scene, cam(), fb);
  eq([r.faces, r.drawn + r.backFaces, r.nearFaces, r.offPicture], [6, 6, 0, 0]);
  ok(r.backFaces >= 3, 'the far sides face away');
  const plain = Array.from(fb.pixels);
  box.scale.x = -ONE; // mirrored: the same box, faces still culled the right way
  r.render(scene, cam(), fb);
  eq([r.drawn, Array.from(fb.pixels)], [6 - r.backFaces, plain]);
  box.scale.x = ONE;
  box.position.set(4000, 0, 0); // far to the right
  r.render(scene, cam(), fb);
  eq([r.drawn, r.offPicture + r.backFaces], [0, 6]);
  box.position.set(0, 84, -350); // just below the eye, its top reaching past the near plane
  r.render(scene, cam(), fb);
  ok(r.nearFaces > 0, 'faces through the near plane');
  eq(r.drawn, 0, "'drop' draws none of them");
  r.nearMode = 'clip';
  r.render(scene, cam(), fb);
  ok(r.drawn > 0, "after switching to 'clip' they draw");
  r.nearMode = 'subdivide';
  r.subdivideSize = 16;
  r.subdivideLevels = 1;
  r.render(scene, cam(), fb);
  r.nearMode = 'wall';
  throws(() => r.render(scene, cam(), fb), /near mode wall/);
  r.nearMode = 'drop';
  r.subdivideSize = 0;
  throws(() => r.render(scene, cam(), fb), /subdivide size 0/);
  r.subdivideSize = 64;
  r.subdivideLevels = -1;
  throws(() => r.render(scene, cam(), fb), /subdivide levels -1/);
  r.subdivideLevels = 2;
  throws(() => new PolyRenderer({ subdivideLevels: 1.5 }), /subdivide levels/);

  // A billboard behind the eye, and one off to the side.
  scene.remove(box);
  const bb = new Billboard(sign, 20, 20);
  scene.add(bb);
  bb.position.set(0, 0, -500);
  r.render(scene, cam(), fb);
  eq([r.faces, r.nearFaces, r.drawn], [1, 1, 0]);
  bb.position.set(5000, 0, 0);
  r.render(scene, cam(), fb);
  eq([r.offPicture, r.drawn], [1, 0]);

  // The camera's focal length and near plane can change between renders.
  const c = cam(),
    flat = new Mesh(planeGeometry(20, 20), { color: [128, 128, 128], doubleSided: true });
  flat.rotation.x = 1024;
  scene.remove(bb);
  scene.add(flat);
  r.render(scene, c, fb);
  const wide = count(fb, rgb15(128, 128, 128));
  c.focal = 512;
  r.render(scene, c, fb);
  ok(count(fb, rgb15(128, 128, 128)) > wide, 'a longer focal length zooms in');
  c.near = 500;
  r.render(scene, c, fb);
  eq(r.drawn, 0, 'a far near plane leaves it out');
  c.focal = 0;
  throws(() => r.render(scene, c, fb), /focal 0/);
  c.focal = 256;
  c.near = 0.5;
  throws(() => r.render(scene, c, fb), /near 0.5/);
}

// --- keyframe clips remember their objects ---
{
  const root = new Group(),
    arm = new Group();
  arm.name = 'arm';
  root.add(arm);
  const clip = new AnimationClip('wave', [
    {
      target: 'arm',
      path: 'rotation.z',
      keys: [
        [0, 0],
        [10, 100],
      ],
    },
    {
      target: 'leg',
      path: 'position.y',
      keys: [
        [0, 5],
        [10, 5],
      ],
    },
  ]);
  clip.apply(root, 5);
  eq(arm.rotation.z, 50);
  const other = new Group();
  other.name = 'arm';
  arm.name = 'old-arm'; // renamed: the clip looks again
  root.add(other);
  clip.apply(root, 10);
  eq([arm.rotation.z, other.rotation.z], [50, 0], 'loops back to 0 at its length');
  clip.apply(root, 3);
  eq(other.rotation.z, 30);
  const leg = new Group();
  leg.name = 'leg';
  root.add(leg); // added later: found on the next apply
  clip.apply(root, 3);
  eq(leg.position.y, 5);
  root.remove(other); // moved away: the clip looks again and finds nothing
  other.rotation.z = 0;
  clip.apply(root, 7);
  eq(other.rotation.z, 0);
  const root2 = new Group(),
    arm2 = new Group();
  arm2.name = 'arm';
  root2.add(arm2);
  clip.apply(root2, 2); // a second figure keeps its own lookups
  eq(arm2.rotation.z, 20);
}

// --- the stroke font ---
{
  throws(() => new VectorFont(3), /font size 3/);
  throws(() => new VectorFont(10.5), /font size/);
  throws(() => new VectorFont(10, { weight: 0 }), /stroke weight 0/);
  throws(() => new VectorFont(10, {}, { A: SANS_STROKES.A }), /needs a ' ' glyph/);
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:!?\'"-+=/()<>%_*# ')
    ok(c in SANS_STROKES, `stroke glyph ${c}`);
  eq(strokeArc(0, 0, 10, 20, 0, 90), [
    [10, 0],
    [9.66, 5.19],
    [8.66, 9.99],
    [7.07, 14.14],
    [5, 17.33],
    [2.59, 19.32],
    [0, 20],
  ]);
  const f = new VectorFont(10);
  eq([f.weight > 1, f.textWidth(''), f.textWidth('I'), f.textWidth('II')], [true, 0, 3, 6]);
  eq(f.textWidth('ab'), f.textWidth('AB'), 'lower case draws as capitals');
  eq(f.textWidth('~'), f.textWidth(' '), 'a missing character is a space');
  const spaced = new VectorFont(10, { tracking: 2 });
  eq(spaced.textWidth('II'), 8, 'tracking between letters, not after the last');
  const fb = new Framebuffer15(64, 24),
    BG = rgb15(0, 0, 128);
  fb.clear(BG);
  f.draw(fb, 'H', 2, 2, { color: W, shadow: null });
  const edge = blend15(BG, W, 1);
  ok(count(fb, W) > 20 && count(fb, edge) > 4, 'solid and softened edge pixels');
  eq(count(fb, W) + count(fb, edge) + count(fb, BG), 64 * 24, 'nothing else');
  eq([fb.pixels[4 * 64 + 3], fb.pixels[4 * 64 + 5]], [W, BG], 'the left stem, then the gap');
  fb.clear(BG);
  f.draw(fb, 'H', 2, 2, { color: W, shadow: 1 });
  ok(count(fb, 1) > 0, 'a shadow');
  fb.clear(BG);
  f.draw(fb, 'I', 'center', 2, { color: W, shadow: null });
  eq(fb.pixels[7 * 64 + 31], W, 'centered: (64 - 3) / 2, then the stem 1.4 in');
  fb.setClip(0, 0, 4, 24);
  fb.clear(BG);
  f.draw(fb, 'HHH', 2, 2, { color: W });
  eq(
    fb.pixels.filter((_, i) => i % 64 >= 4).every((p) => p === BG),
    true,
    'nothing past the clip',
  );
  fb.resetClip();
  const big = new Framebuffer15(160, 40);
  big.clear(BG);
  new VectorFont(22).draw(big, 'ROSIE 0.15?', 2, 4);
  eq(fnv32(new Uint8Array(big.pixels.buffer)), 'a428c611', 'the glyphs draw the same pixels');
}

console.log(`PASS poly-tools (${checks} checks)`);
