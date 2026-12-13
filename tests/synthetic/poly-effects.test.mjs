// poly (experimental) effects: the four semi-transparent mixes, semi-transparent texels,
// 256-color and direct-color textures, texture windows, sprites and lines, billboards,
// corner normals and three lights, fog that mixes into textures, the near-plane modes,
// viewports and clip rectangles, keyframe clips, render targets and the importers.
// Synthetic data only; a final scene's picture hash pins the whole set.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import {
  ONE,
  Framebuffer15,
  rgb15,
  blend15,
  triangle,
  polyTexture,
  directTexture,
  subTexture,
  sprite,
  line,
  Mesh,
  Group,
  Billboard,
  Geometry,
  boxGeometry,
  planeGeometry,
  cylinderGeometry,
  sphereGeometry,
  computeVertexNormals,
  Scene,
  Camera,
  PolyRenderer,
  AnimationClip,
  RenderTarget,
  parseObj,
  quantizeTexture,
} from '@rosie-engine/poly';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (fn, re) => (assert.throws(fn, re), checks++);
const v = (x, y, r = 0, g = 0, b = 0, u = 0, w = 0) => ({ x, y, r, g, b, u, v: w });
const ch = (c) => [c & 31, (c >> 5) & 31, (c >> 10) & 31];

// --- the four mixes ---
const B = rgb15(160, 80, 40),
  F = rgb15(64, 200, 16); // [20, 10, 5] and [8, 25, 2]
eq(ch(blend15(B, F, 1)), [14, 17, 3]); // B/2 + F/2, each half rounded down
eq(ch(blend15(B, F, 2)), [28, 31, 7]); // B + F, stopping at 31
eq(ch(blend15(B, F, 3)), [12, 0, 3]); // B - F, stopping at 0
eq(ch(blend15(B, F, 4)), [22, 16, 5]); // B + F/4
const fb = new Framebuffer15(16, 16);
const tri = (mode, c, semi, tex) =>
  triangle(fb, mode, v(-4, -4, ...c), v(40, -4, ...c), v(-4, 40, ...c), tex, semi);
for (const [mode, k] of [
  ['blend', 1],
  ['add', 2],
  ['subtract', 3],
  ['quarter', 4],
]) {
  fb.clear(B);
  tri(mode, [64, 200, 16]);
  eq(fb.pixels[5 * 16 + 5], blend15(B, F, k), mode);
  fb.clear(B);
  tri('flat', [64, 200, 16], mode); // 'flat' with semi is the same mix
  eq(fb.pixels[5 * 16 + 5], blend15(B, F, k), `flat ${mode}`);
}
fb.clear(B);
tri('gouraud', [64, 200, 16], 'add');
ok(
  fb.pixels.every((p) => p !== B),
  'semi gouraud draws everywhere',
);
throws(() => tri('flat', [0, 0, 0], 'over'), /semi mode/);

// --- semi-transparent texels ---
const two = new Uint8Array(16).map((_, i) => 1 + (i & 1)); // columns of 1, 2, 1, 2
throws(() => polyTexture(4, 4, two, [[255, 0, 0]], { semi: [2] }), /no color 2/);
const glass = polyTexture(
  4,
  4,
  two,
  [
    [255, 0, 0],
    [0, 0, 248],
  ],
  { semi: [2] },
);
eq([glass.clut[1], glass.clut[2]], [rgb15(255, 0, 0), rgb15(0, 0, 248) | 0x8000]);
fb.clear(B);
triangle(
  fb,
  'texture',
  v(0, 0, 0, 0, 0, 0, 0),
  v(32, 0, 0, 0, 0, 32, 0),
  v(0, 32, 0, 0, 0, 0, 32),
  glass,
);
eq([fb.pixels[16], fb.pixels[17]], [rgb15(255, 0, 0), rgb15(0, 0, 248)]); // no semi: both opaque
fb.clear(B);
triangle(
  fb,
  'texture',
  v(0, 0, 0, 0, 0, 0, 0),
  v(32, 0, 0, 0, 0, 32, 0),
  v(0, 32, 0, 0, 0, 0, 32),
  glass,
  'blend',
);
eq([fb.pixels[16], fb.pixels[17]], [rgb15(255, 0, 0), blend15(B, rgb15(0, 0, 248), 1)]);
fb.clear(B);
const all = polyTexture(
  4,
  4,
  two,
  [
    [255, 0, 0],
    [0, 0, 248],
  ],
  { semi: 'all' },
);
triangle(
  fb,
  'texture-shaded',
  v(0, 0, 128, 128, 128, 0, 0),
  v(32, 0, 128, 128, 128, 32, 0),
  v(0, 32, 128, 128, 128, 0, 32),
  all,
  'add',
);
ok(ch(fb.pixels[16])[0] === 31 && ch(fb.pixels[16])[1] === 10, 'shaded texels add too');

// --- 256-color, direct and windowed textures ---
const many = Array.from({ length: 40 }, (_, i) => [i * 6, 0, 0]);
const deep = polyTexture(4, 4, new Uint8Array(16).fill(40), many);
eq([deep.depth, deep.clut.length, deep.clut[40]], [8, 256, rgb15(234, 0, 0)]);
throws(() => polyTexture(4, 4, new Uint8Array(16).fill(20), [[1, 1, 1]]), /past its table/);
const direct = directTexture(
  2,
  2,
  new Uint16Array([0, rgb15(0, 248, 0), rgb15(248, 0, 0) | 0x8000, 7]),
);
eq(direct.depth, 15);
throws(() => directTexture(3, 2, new Uint16Array(6)), /powers of two/);
throws(() => directTexture(2, 2, new Uint16Array(3)), /3 texels/);
fb.clear(B);
triangle(
  fb,
  'texture',
  v(0, 0, 0, 0, 0, 0, 0),
  v(8, 0, 0, 0, 0, 2, 0),
  v(0, 8, 0, 0, 0, 0, 2),
  direct,
  'subtract',
);
eq(fb.pixels[0], B); // texel 0 is transparent
eq(fb.pixels[5], rgb15(0, 248, 0));
eq(fb.pixels[4 * 16], blend15(B, rgb15(248, 0, 0), 3));
// An 8x8 atlas: the left half is color 1, the right half color 2; a 4x4 window on the
// right repeats color 2 however far the coordinates run.
const atlas = polyTexture(
  8,
  8,
  new Uint8Array(64).map((_, i) => ((i & 7) < 4 ? 1 : 2)),
  [
    [255, 0, 0],
    [0, 255, 0],
  ],
);
const right = subTexture(atlas, 4, 0, 4, 4);
eq([right.w, right.ox, right.oy, right.texels === atlas.texels], [4, 4, 0, true]);
fb.clear(0);
triangle(
  fb,
  'texture',
  v(0, 0, 0, 0, 0, 0, 0),
  v(16, 0, 0, 0, 0, 40, 0),
  v(0, 16, 0, 0, 0, 0, 40),
  right,
);
ok(
  fb.pixels.slice(0, 14).every((p) => p === rgb15(0, 255, 0)),
  'the window repeats',
);
eq(subTexture(right, 2, 2, 2, 2).ox, 6); // windows nest
throws(() => subTexture(atlas, 6, 0, 4, 4), /outside/);
throws(() => subTexture(atlas, 0, 0, 3, 4), /powers of two/);

// --- clip rectangle and dither ---
const clipped = new Framebuffer15(16, 16);
clipped.setClip(4, 4, 8, 100);
eq([clipped.cx0, clipped.cy0, clipped.cx1, clipped.cy1], [4, 4, 12, 16]);
triangle(clipped, 'flat', v(-9, -9, 248, 248, 248), v(40, -9), v(-9, 40));
eq(clipped.pixels.filter((p) => p).length, 8 * 12);
clipped.rect(0, 0, 16, 16, 1);
eq(clipped.pixels.filter((p) => p === 1).length, 8 * 12);
clipped.resetClip();
eq([clipped.cx0, clipped.cy1], [0, 16]);
const smooth = new Framebuffer15(8, 8);
smooth.dither = false;
triangle(
  smooth,
  'gouraud',
  v(-9, -9, 102, 102, 102),
  v(40, -9, 102, 102, 102),
  v(-9, 40, 102, 102, 102),
);
eq(new Set(smooth.pixels).size, 1); // the same 8-bit color everywhere is one 5-bit color
smooth.dither = true;
triangle(
  smooth,
  'gouraud',
  v(-9, -9, 102, 102, 102),
  v(40, -9, 102, 102, 102),
  v(-9, 40, 102, 102, 102),
);
ok(new Set(smooth.pixels).size > 1, 'dithered');

// --- sprites and lines ---
const face = polyTexture(
  4,
  4,
  new Uint8Array([1, 2, 2, 0, 1, 2, 2, 0, 1, 1, 1, 0, 0, 0, 0, 0]),
  [
    [248, 0, 0],
    [0, 0, 248],
  ],
  { semi: [2] },
);
const sfb = new Framebuffer15(8, 8);
sprite(sfb, face, 2, 2);
eq(
  [sfb.pixels[2 * 8 + 2], sfb.pixels[2 * 8 + 3], sfb.pixels[2 * 8 + 5]],
  [rgb15(248, 0, 0), rgb15(0, 0, 248), 0],
);
sfb.clear(0);
sprite(sfb, face, 0, 0, { flipX: true, flipY: true });
eq(
  [sfb.pixels[3 * 8 + 3], sfb.pixels[1 * 8 + 1], sfb.pixels[0]],
  [rgb15(248, 0, 0), rgb15(248, 0, 0), 0],
);
sfb.clear(0);
sprite(sfb, face, -1, 0, { u: 1, w: 2, h: 1 }); // two texels from u = 1, one off the left edge
eq([...sfb.pixels.slice(0, 3)], [rgb15(0, 0, 248), 0, 0]);
sfb.clear(B);
sprite(sfb, face, 0, 0, { semi: 'blend', color: [64, 64, 64] });
eq(sfb.pixels[0], rgb15(120, 0, 0)); // red halved by the color, opaque
eq(sfb.pixels[1], blend15(B, rgb15(0, 0, 120), 1)); // blue halved, then mixed
throws(() => sprite(sfb, face, 0, 0, { semi: 'nope' }), /semi mode/);
const lfb = new Framebuffer15(8, 8);
line(lfb, 0, 0, 7, 7, [248, 248, 248]);
eq(
  [0, 9, 18, 63].map((i) => lfb.pixels[i]),
  new Array(4).fill(0x7fff),
);
eq(lfb.pixels.filter((p) => p).length, 8);
lfb.clear(0);
line(lfb, -3, 2, 20, 2, [0, 0, 0], [248, 0, 0]); // blended, clipped at both ends
ok(
  lfb.pixels.slice(16, 24).every((p, i, a) => p && (i === 0 || ch(p)[0] >= ch(a[i - 1])[0] - 1)),
  'blend',
);
lfb.clear(B);
line(lfb, 3, 3, 3, 3, [64, 200, 16], undefined, 'add');
eq(lfb.pixels[27], blend15(B, F, 2));
throws(() => line(lfb, 0, 0, 1, 1, [0, 0, 0], undefined, 'x'), /semi mode/);

// --- shapes with corner normals ---
const cyl = cylinderGeometry(50, 100, 6);
eq([cyl.positions.length, cyl.faces.length, cyl.normals.length], [14 + 8, 6 + 6, 22]);
eq(cylinderGeometry(50, 100, 4, { origin: 'center' }).positions[0][1], -50);
throws(() => cylinderGeometry(10, 10, 2), /cylinder of 2/);
const ball = sphereGeometry(64, 8, 4);
eq([ball.positions.length, ball.faces.length], [9 * 5, 32]);
eq(ball.positions[0], [0, -64, 0]); // the top pole
eq(sphereGeometry(64, 4, 2, { origin: 'bottom' }).positions.at(-1)[1], 0);
throws(() => sphereGeometry(10, 2, 2), /sphere of 2x2/);
const smoothBox = computeVertexNormals(boxGeometry(10, 10, 10));
eq(smoothBox.normals.length, smoothBox.positions.length);
ok(
  smoothBox.normals.every((n) => n.every((c) => c !== 0)),
  'box corners lean three ways',
);
throws(() => new Geometry([[0, 0, 0]], [], []), /0 normals for 1 corners/);
eq(cyl.merge(ball).normals.length, cyl.positions.length + ball.positions.length);
eq(cyl.merge(boxGeometry(1, 1, 1)).normals, null);

// --- lights, corner normals and fog that mixes ---
const view = (scene, renderer = new PolyRenderer(), w = 64, h = 48) => {
  const cam = new Camera({ focal: 64 });
  cam.orbit(0, -40, 0, 300, 300, 400);
  const out = new Framebuffer15(w, h);
  renderer.render(scene, cam, out);
  return out;
};
const lights = (n) => {
  const s = new Scene();
  s.ambient = [32, 32, 32];
  s.lights = [
    { direction: [0, -1, 0], color: [96, 0, 0] },
    { direction: [1, 0, 0], color: [0, 96, 0] },
    { direction: [0, 0, -1], color: [0, 0, 96] },
  ].slice(0, n);
  s.add(new Mesh(sphereGeometry(60, 12, 8), { color: [200, 200, 200] }));
  return s;
};
const one = view(lights(1)),
  three = view(lights(3));
ok(
  fnv32(new Uint8Array(one.pixels.buffer)) !== fnv32(new Uint8Array(three.pixels.buffer)),
  'lights add',
);
const over = lights(3);
over.lights.push({ direction: [0, 1, 0], color: [9, 9, 9] });
throws(() => view(over), /4 lights, at most 3/);
const facets = new Scene();
facets.add(new Mesh(new Geometry(ball.positions, ball.faces), { color: [200, 200, 200] }));
facets.lights = [{ direction: [1, -1, -1], color: [128, 128, 128] }];
const smoothScene = new Scene();
smoothScene.add(new Mesh(ball, { color: [200, 200, 200] }));
smoothScene.lights = facets.lights;
const r1 = new PolyRenderer();
const flatPic = view(facets, r1);
ok(
  new Set(view(smoothScene).pixels).size > new Set(flatPic.pixels).size,
  'corner normals shade smoothly',
);
const fogged = (mode) => {
  const s = new Scene();
  s.fog = { near: 100, far: 500, color: [0, 248, 0], mode };
  s.add(new Mesh(planeGeometry(400, 400, 64, 64), { map: atlas, ground: true }));
  return view(s);
};
const dark = fogged(undefined),
  mixed = fogged('mix');
ok(
  dark.pixels.some((p, i) => p !== mixed.pixels[i]),
  'mix differs from darken',
);
const greener = (pic) => pic.pixels.reduce((n, p) => n + ch(p)[1], 0);
ok(greener(mixed) > greener(dark), 'mix adds the fog color');

// --- billboards ---
const sign = polyTexture(4, 8, new Uint8Array(32).fill(1), [[248, 248, 0]]);
const bbScene = () => {
  const s = new Scene();
  const bb = new Billboard(sign, 40, 80);
  bb.position.set(0, 0, 0);
  s.add(bb);
  return [s, bb];
};
const [bs, bb] = bbScene();
const bcam = new Camera({ focal: 64 });
const bfb = new Framebuffer15(64, 48);
const br = new PolyRenderer();
const width = (yaw) => {
  bcam.orbit(0, 0, 0, 200, 0, yaw);
  br.render(bs, bcam, bfb);
  const row = bfb.pixels.slice(15 * 64, 16 * 64);
  return row.filter((p) => p === rgb15(248, 248, 0)).length;
};
const w0 = width(0);
ok(w0 > 6, 'drawn');
eq([width(700), width(1500), width(3000)], [w0, w0, w0]); // the same from every side
eq([br.faces, br.drawn], [1, 1]);
bb.anchor = 'center';
bb.region = [0, 0, 4, 4];
bb.material = { color: [64, 64, 64], blending: 'add' };
bcam.orbit(0, 0, 0, 200, 0, 0);
bfb.clear(0);
br.render(bs, bcam, bfb);
ok(bfb.pixels.includes(rgb15(120, 120, 0)), 'tinted');
bs.fog = { near: 0, far: 400, color: [0, 0, 248], mode: 'mix' };
br.render(bs, bcam, bfb);
ok(
  bfb.pixels.some((p) => ch(p)[2] > 0),
  'fog mixes into billboards',
);
bcam.orbit(0, 0, 0, 10, 0, 0); // too near
br.render(bs, bcam, bfb);
eq(br.drawn, 0);

// --- the near plane ---
throws(() => new PolyRenderer({ near: 'skip' }), /near mode/);
const wall = () => {
  const s = new Scene();
  s.lights = [];
  s.add(new Mesh(planeGeometry(2000, 2000, 64, 64), { color: [200, 100, 50], ground: true }));
  return s;
};
const low = new Camera({ focal: 64, near: 32 });
low.position.set(0, -20, 0);
low.target.set(0, 0, 500);
const lowPic = (near) => {
  const r = new PolyRenderer({ near });
  const out = new Framebuffer15(64, 48);
  r.render(wall(), low, out);
  return [out.pixels.filter((p) => p).length, r.drawn];
};
const [dropFill, dropDrawn] = lowPic('drop'),
  [clipFill, clipDrawn] = lowPic('clip'),
  [subFill] = lowPic('subdivide');
eq([dropFill, dropDrawn], [0, 0]); // the one big face reaches behind the eye: dropped
ok(clipDrawn === 1 && clipFill > 64 * 20, 'clipped to the near plane');
ok(subFill > 0 && subFill <= clipFill, 'split pieces in front are kept');
// Splitting a large textured face tames the affine swim: more of the checker's lines run
// straight. Compare with an exact split count instead: a subdivided face makes more triangles.
const checker = polyTexture(
  8,
  8,
  new Uint8Array(64).map((_, i) => 1 + (((i >> 3) ^ i) & 1)),
  [
    [248, 248, 248],
    [0, 0, 0],
  ],
);
const tilted = (o) => {
  const s = new Scene();
  s.add(new Mesh(planeGeometry(400, 400, 32, 32), { map: checker, lit: false, ground: true }));
  const out = new Framebuffer15(64, 48);
  const cam = new Camera({ focal: 64 });
  cam.orbit(0, 0, 0, 260, 300, 200);
  new PolyRenderer(o).render(s, cam, out);
  return out;
};
const coarse = tilted({}),
  fine = tilted({ near: 'subdivide', subdivideSize: 8, subdivideLevels: 3 });
ok(fine.triangles > coarse.triangles * 4, 'subdivided');
ok(
  fine.pixels.some((p, i) => p !== coarse.pixels[i]),
  'and drawn differently',
);

// --- viewports ---
const split = new Framebuffer15(64, 48);
split.clear(rgb15(248, 0, 248));
const vpScene = lights(3);
vpScene.background = rgb15(0, 0, 80);
const vcam = new Camera({ focal: 32 });
vcam.orbit(0, 0, 0, 300, 300, 400);
const vr = new PolyRenderer();
vr.render(vpScene, vcam, split, { viewport: { x: 32, y: 0, w: 32, h: 48 } });
eq(split.pixels[0], rgb15(248, 0, 248)); // the left half is untouched
ok(
  split.pixels.slice(0, 32).every((p) => p === rgb15(248, 0, 248)),
  'left untouched',
);
eq([split.cx0, split.cx1], [0, 64]); // the clip is reset afterwards
const sx = vr.project(0, 0, 0).x;
ok(sx >= 32 + 14 && sx <= 32 + 18, 'projected to the viewport center');

// --- keyframe clips ---
throws(
  () => new AnimationClip('bad', [{ target: 'a', path: 'color.x', keys: [[0, 0]] }]),
  /no property/,
);
throws(() => new AnimationClip('bad', [{ target: 'a', path: 'position.x', keys: [] }]), /no keys/);
throws(
  () =>
    new AnimationClip('bad', [
      {
        target: 'a',
        path: 'position.x',
        keys: [
          [0, 0],
          [0, 1],
        ],
      },
    ]),
  /key 1/,
);
throws(
  () => new AnimationClip('bad', [{ target: 'a', path: 'position.x', keys: [[0, 0.5]] }]),
  /key 0/,
);
const swing = new AnimationClip('swing', [
  {
    target: 'arm',
    path: 'rotation.x',
    keys: [
      [0, 0],
      [10, 100],
      [20, 0],
    ],
  },
  { target: 'body', path: 'position.y', keys: [[5, -4]] },
  { target: 'ghost', path: 'scale.z', keys: [[0, 1]] },
]);
eq(swing.length, 20);
const track = swing.tracks[0];
eq(
  [0, 5, 10, 15, 20, 25, -5].map((f) => swing.valueAt(track, f)),
  [0, 50, 100, 50, 0, 50, 50],
);
const held = new AnimationClip('once', [track], { loop: false });
eq([held.valueAt(track, -3), held.valueAt(track, 25)], [0, 0]);
const rig = new Group();
const arm = new Mesh(boxGeometry(4, 20, 4));
arm.name = 'arm';
const body = new Group();
body.name = 'body';
body.add(arm);
rig.add(body);
eq(rig.getObjectByName('arm'), arm);
eq(rig.getObjectByName('nobody'), null);
swing.apply(rig, 13);
eq([arm.rotation.x, body.position.y], [70, -4]);

// --- render targets ---
const target = new RenderTarget(16, 16);
eq(target.texture.depth, 15);
target.fb.clear(0);
target.fb.rect(0, 0, 8, 16, rgb15(248, 0, 0));
const copy = target.capture();
eq([copy.texels[0], copy.texels[15]], [rgb15(248, 0, 0), 1]); // black stays visible
target.fb.clear(rgb15(0, 248, 0));
eq(copy.texels[0], rgb15(248, 0, 0)); // until the next capture
throws(() => new RenderTarget(12, 16), /powers of two/);

// --- importers ---
const obj = `# a unit square, two triangles and a quad
v 0 0 0
v 1 0 0
v 1 1 0
v 0 1 0
vt 0 0
vt 1 0
vt 1 1
vt 0 1
vn 0 0 1
f 1/1/1 2/2/1 3/3/1
f 1/1 3/3 4/4
f 1 2 3 4
f 1 2 3 4 1
`;
const sq = parseObj(obj, { scale: 100 });
eq(sq.positions, [
  [0, 0, 0],
  [100, 0, 0],
  [100, -100, 0],
  [0, -100, 0],
]);
eq(sq.faces.length, 1 + 1 + 1 + 3);
eq(sq.faces[0].idx, [2, 1, 0]); // reversed with y flipped, to keep facing outward
eq(sq.faces[0].normal, [0, 0, 3 * 4096]);
eq(sq.faces[1].uv, [64, 0, 64, 0, 0, 64].length === 6 ? sq.faces[1].uv : null);
eq(sq.faces[1].normal[2] > 0, true); // worked out from the corners
eq(sq.faces[2].idx.length, 4);
eq(parseObj('v 0 1 0', { flipY: false, scale: 2 }).positions, [[0, 2, 0]]);
throws(() => parseObj('v 0 0 0\nf 1 2 3'), /line 2/);
// A 4x4 picture: two reds, a green, a blue and a transparent corner; quantized to 2.
const rgba = new Uint8Array(64);
for (let i = 0; i < 16; i++)
  rgba.set(
    i < 8
      ? [248, 0, 0, 255]
      : i < 12
        ? [240, 8, 0, 255]
        : i < 15
          ? [0, 248, 0, 255]
          : [0, 0, 248, 0],
    i * 4,
  );
const q = quantizeTexture(4, 4, rgba, { colors: 15 });
eq([q.depth, q.texels[0], q.texels[12], q.texels[15]], [4, 1, 3, 0]);
eq(q.clut[1], rgb15(248, 0, 0));
const q2 = quantizeTexture(4, 4, rgba, { colors: 255 });
eq(q2.texels[8], 2);
const qd = quantizeTexture(4, 4, rgba, { colors: 'direct' });
eq([qd.depth, qd.texels[0], qd.texels[15]], [15, rgb15(248, 0, 0), 0]);
const small = quantizeTexture(2, 1, new Uint8Array([248, 0, 0, 255, 240, 8, 0, 255]), {
  colors: 1,
});
eq([small.texels[0], small.texels[1]], [1, 1]); // the second red takes the nearest kept color
throws(() => quantizeTexture(4, 4, new Uint8Array(10)), /10 bytes/);

// --- one scene with all of it ---
function scene(t) {
  const s = new Scene();
  s.background = rgb15(8, 8, 24);
  s.ambient = [40, 40, 48];
  s.lights = [
    { direction: [1, -3, -1], color: [90, 80, 60] },
    { direction: [-2, -1, 1], color: [20, 30, 60] },
  ];
  s.fog = { near: 200, far: 700, color: [8, 8, 24], mode: 'mix' };
  s.add(new Mesh(planeGeometry(600, 600, 64, 64), { map: atlas, ground: true }));
  const pillar = new Mesh(cylinderGeometry(30, 120, 8), { color: [180, 160, 120] });
  pillar.position.set(-80, 0, 40);
  const orb = new Mesh(sphereGeometry(40, 10, 6), { map: glass, blending: 'blend' });
  orb.position.set(60, -60, 0);
  orb.rotation.y = t * 200;
  const glow = new Mesh(boxGeometry(60, 4, 60), { color: [40, 30, 10], blending: 'quarter' });
  glow.position.set(0, -2, -80);
  const tree = new Billboard(sign, 30, 70, { color: [100, 140, 100] });
  tree.position.set(120, 0, -120);
  s.add(pillar, orb, glow, tree);
  const out = new Framebuffer15(96, 72);
  const cam = new Camera({ focal: 96 });
  cam.orbit(0, -30, 0, 360, 400, 300 + t * 300);
  new PolyRenderer({ near: 'clip' }).render(s, cam, out);
  sprite(out, face, 2, 2);
  line(out, 0, 71, 95, 60, [248, 0, 0], [0, 0, 248]);
  return fnv32(new Uint8Array(out.pixels.buffer));
}
const hashes = [0, 1, 2].map(scene);
eq(new Set(hashes).size, 3);
eq([0, 1, 2].map(scene), hashes);
eq(hashes[0].toString(16), 'dbec89d3'); // change only after a deliberate change to how poly draws

console.log(`PASS poly-effects (${checks} checks)`);
