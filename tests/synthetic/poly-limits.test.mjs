// poly (experimental) hardware check: the meter the drawing functions record into, and the
// report HardwareCheck makes from it against a set of PolyLimits. The check never changes a
// pixel. Synthetic data only.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import {
  Framebuffer15,
  HardwareCheck,
  POLY_LIMITS_STRICT,
  POLY_LIMITS_LOOSE,
  POLY_LIMITS_HARDWARE,
  DISPLAY_SIZES,
  triangle,
  polyTexture,
  sprite,
  transformSprite,
  line,
  PixelFont,
  FONT_3X5,
  VectorFont,
  Mesh,
  Scene,
  Camera,
  PolyRenderer,
  boxGeometry,
  planeGeometry,
  Geometry,
} from '@rosie-engine/poly';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (fn, re) => (assert.throws(fn, re), checks++);
const v = (x, y, u = 0, w = 0) => ({ x, y, r: 128, g: 128, b: 128, u, v: w });
const hash = (fb) => fnv32(new Uint8Array(fb.pixels.buffer));
const rules = (report) => report.map((r) => r.rule);

// One frame: begin, draw, end.
function frame(limits, fb, draw) {
  const check = new HardwareCheck(limits);
  check.begin(fb);
  draw(fb);
  return { report: check.end(), meter: check.meter };
}

const tex = polyTexture(4, 4, new Uint8Array(16).fill(1), [[200, 100, 50]]);
const holed = polyTexture(4, 4, new Uint8Array(16).fill(1).fill(0, 0, 1), [[200, 100, 50]]);

// --- presets ---
ok(DISPLAY_SIZES.some(([w, h]) => w === 320 && h === 240));
ok(DISPLAY_SIZES.some(([w, h]) => w === 640 && h === 480));
eq(Object.keys(POLY_LIMITS_LOOSE), ['primitives', 'fill']);
ok(Object.values(POLY_LIMITS_STRICT).every((r) => r.mode === 'check'));

// --- a cleared frame within every limit reports nothing ---
{
  const { report, meter } = frame(POLY_LIMITS_STRICT, new Framebuffer15(320, 240), (fb) => {
    fb.clear(0);
    triangle(fb, 'flat', v(0, 0), v(10, 0), v(0, 10));
  });
  eq(report, []);
  eq(meter.primitives, 2); // the clear and the triangle
}

// --- resolution ---
eq(rules(frame(POLY_LIMITS_STRICT, new Framebuffer15(300, 200), (fb) => fb.clear(0)).report), [
  'resolution',
]);
eq(
  frame(
    { resolution: { mode: 'check', sizes: [[300, 200]] } },
    new Framebuffer15(300, 200),
    () => {},
  ).report,
  [],
);

// --- primitives, counted in triangle equivalents ---
{
  const limits = { primitives: { mode: 'check', limit: 3 } };
  const { report, meter } = frame(limits, new Framebuffer15(64, 64), (fb) => {
    triangle(fb, 'flat', v(0, 0), v(8, 0), v(0, 8)); // 1
    triangle(fb, 'flat', v(0, 0), v(8, 0), v(8, 0)); // degenerate, still sent: 1
    sprite(fb, tex, 2, 2); // 1
    transformSprite(fb, tex, 20, 20, { angle: 512 }); // 2
    line(fb, 0, 0, 5, 5, [255, 255, 255]); // 1
    fb.rect(0, 0, 2, 2, 1); // 1
    fb.dim(0, 0, 4, 4); // 1
  });
  eq(meter.primitives, 8);
  eq(report, [{ rule: 'primitives', count: 8, message: '8 primitives (budget 3)' }]);
}
// Text: one primitive per glyph (and per shadow glyph).
{
  const { meter } = frame({}, new Framebuffer15(64, 64), (fb) => {
    new PixelFont(FONT_3X5).draw(fb, 'AB', 0, 0);
  });
  eq(meter.primitives, 4);
  const vf = frame({}, new Framebuffer15(64, 64), (fb) =>
    new VectorFont(8).draw(fb, 'A B', 0, 0, { shadow: null }),
  );
  eq(vf.meter.primitives, 2); // the space has no pixels
}

// --- fill: each pixel 1, plus 1 if textured, plus 1 if semi-transparent ---
{
  const { meter } = frame({}, new Framebuffer15(64, 64), (fb) => {
    fb.rect(0, 0, 10, 10, 1); // 100 plain
    sprite(fb, tex, 20, 20); // 16 textured
    sprite(fb, tex, 30, 30, { semi: 'add' }); // 16 textured, semi
    fb.dim(40, 40, 5, 2); // 10 semi
    fb.rect(60, 60, 10, 10, 1); // clipped to 4 x 4
  });
  eq(meter.pixels, [116, 16, 10, 16]);
  eq(meter.weightedFill(), 116 + 16 * 2 + 10 * 2 + 16 * 3);
  eq(meter.weightedFill({ texture: 3, semi: 0 }), 116 + 16 * 4 + 10 + 16 * 4);
  const r = frame({ fill: { mode: 'check', limit: 100 } }, new Framebuffer15(64, 64), (fb) =>
    fb.rect(0, 0, 11, 10, 1),
  );
  eq(r.report, [{ rule: 'fill', count: 110, message: 'fill 110 (budget 100)' }]);
  const w = frame(
    { fill: { mode: 'check', limit: 100, weights: { texture: 0, semi: 0 } } },
    new Framebuffer15(64, 64),
    (fb) => fb.dim(0, 0, 10, 10),
  );
  eq(w.report, []);
}
// A triangle's fill is the pixels it filled, the same count as fb.filled.
{
  const { meter } = frame({}, new Framebuffer15(64, 64), (fb) => {
    triangle(fb, 'texture', v(0, 0, 0, 0), v(8, 0, 4, 0), v(0, 8, 0, 4), tex);
    eq(meter0(fb), fb.filled);
  });
  eq(meter.pixels[1], 36);
}
function meter0(fb) {
  return fb.meter.pixels.reduce((s, n) => s + n, 0);
}

// --- polygon size and screen range ---
{
  const { report } = frame(POLY_LIMITS_STRICT, new Framebuffer15(320, 240), (fb) => {
    fb.clear(0);
    triangle(fb, 'flat', v(-500, 0), v(600, 0), v(0, 100)); // 1100 wide
    triangle(fb, 'flat', v(0, -1100), v(10, 0), v(0, 10)); // corner above -1024, 1110 tall
    sprite(fb, tex, -1030, 0);
  });
  eq(rules(report), ['polygonSize', 'screenRange']);
  eq(report[0], {
    rule: 'polygonSize',
    count: 2,
    message: 'triangle 1100x100 (at most 1023x511)',
    x: -500,
    y: 0,
  });
  eq(report[1].count, 2);
  eq(report[1].message, 'corner outside -1024..1023 (x 0..10, y -1100..10)');
}

// --- texture size and coordinates ---
{
  const big = polyTexture(512, 8, new Uint8Array(512 * 8).fill(1), [[1, 2, 3]]);
  const { report } = frame(POLY_LIMITS_STRICT, new Framebuffer15(320, 240), (fb) => {
    fb.clear(0);
    sprite(fb, big, 0, 0, { w: 16 });
    triangle(fb, 'texture', v(0, 0, 0, 0), v(30, 0, 300, 0), v(0, 30, 0, 30), tex);
  });
  eq(report, [
    {
      rule: 'textureSize',
      count: 2,
      message: 'texture 512x8 (at most 256x256)',
      x: 0,
      y: 0,
    },
  ]);
  const uv = frame(POLY_LIMITS_STRICT, new Framebuffer15(320, 240), (fb) => {
    fb.clear(0);
    triangle(fb, 'texture', v(0, 0, 0, 0), v(30, 0, 300, 0), v(0, 30, 0, 30), tex);
    triangle(fb, 'texture', v(0, 0, 0, 0), v(30, 0, 256, 0), v(0, 30, 0, 255), tex); // fine
  });
  eq(uv.report[0].message, 'texture coordinates 0..299, 0..29 outside 0..255');
  eq(uv.report[0].count, 1);
  // Sprites wrap their coordinates inside the texture (as the hardware's 8-bit u and v
  // do), so a sprite wider than its texture, or starting past it, reads only its texels.
  const wrap = frame(POLY_LIMITS_STRICT, new Framebuffer15(320, 240), (fb) => {
    fb.clear(0);
    sprite(fb, tex, 0, 0, { w: 320, h: 20 });
    sprite(fb, tex, 0, 40, { u: 300, v: 260, w: 8, h: 8 });
    transformSprite(fb, tex, 100, 100, { u: 500, w: 300, h: 4, angle: 100 });
  });
  eq(wrap.report, []);
}

// --- extensions: fog mixed into a texture, near-plane clipping ---
{
  const { report } = frame(POLY_LIMITS_STRICT, new Framebuffer15(320, 240), (fb) => {
    fb.clear(0);
    const f = { ...v(0, 0), fr: 8, fg: 8, fb: 8 };
    triangle(fb, 'texture-fog', f, { ...f, x: 8 }, { ...f, y: 8 }, tex);
  });
  eq(report, [
    { rule: 'extensions', count: 1, message: 'beyond the hardware: fog mixed into textures' },
  ]);
  const scene = new Scene();
  scene.add(new Mesh(planeGeometry(2000, 2000), { color: [100, 100, 100] }));
  const camera = new Camera();
  camera.position.set(0, -40, -900);
  camera.lookAt(0, 0, 0);
  // (Clipped near the eye, the floor's triangles also grow past the size limits.)
  const at = (near) =>
    frame({ extensions: { mode: 'check' } }, new Framebuffer15(320, 240), (fb) =>
      new PolyRenderer({ near }).render(scene, camera, fb),
    ).report;
  eq(at('drop'), []);
  eq(at('subdivide'), []);
  const clip = at('clip');
  eq(rules(clip), ['extensions']);
  eq(clip[0].message, 'beyond the hardware: near-plane clipping');
}

// --- keptPicture: the frame must replace the whole picture ---
{
  const strict = { keptPicture: { mode: 'check' } };
  const fb = new Framebuffer15(16, 16);
  eq(rules(frame(strict, fb, () => {}).report), ['keptPicture']);
  eq(frame(strict, fb, (f) => f.clear(0)).report, []);
  eq(frame(strict, fb, (f) => f.rect(0, 0, 16, 16, 3)).report, []);
  eq(rules(frame(strict, fb, (f) => f.rect(0, 0, 16, 15, 3)).report), ['keptPicture']);
  // Two opaque triangles covering the picture (a gouraud sky).
  const sky = (f) => {
    triangle(f, 'gouraud', v(0, 0), v(16, 0), v(0, 16));
    triangle(f, 'gouraud', v(16, 0), v(16, 16), v(0, 16));
  };
  eq(frame(strict, fb, sky).report, []);
  // Semi-transparent ones keep what was there.
  eq(
    rules(
      frame(strict, fb, (f) => {
        triangle(f, 'blend', v(0, 0), v(16, 0), v(0, 16));
        triangle(f, 'blend', v(16, 0), v(16, 16), v(0, 16));
      }).report,
    ),
    ['keptPicture'],
  );
  // Opaque sprites cover; one with a transparent texel does not.
  const tiles = (t) => (f) => {
    for (let y = 0; y < 16; y += 4) for (let x = 0; x < 16; x += 4) sprite(f, t, x, y);
  };
  eq(frame(strict, fb, tiles(tex)).report, []);
  eq(rules(frame(strict, fb, tiles(holed)).report), ['keptPicture']);
}

// --- the check never changes a pixel ---
{
  const scene = new Scene();
  scene.fog = { near: 100, far: 900, color: [40, 40, 80], mode: 'mix' };
  scene.lights = [{ direction: [1, -2, 1], color: [200, 200, 200] }];
  const crate = polyTexture(
    8,
    8,
    Uint8Array.from({ length: 64 }, (_, i) => 1 + ((i ^ (i >> 3)) & 1)),
    [
      [200, 160, 90],
      [90, 60, 30],
    ],
  );
  for (let i = 0; i < 5; i++) {
    const m = new Mesh(boxGeometry(80, 80, 80), { map: crate });
    m.position.set(i * 120 - 240, 0, i * 90);
    m.rotation.y = i * 300;
    scene.add(m);
  }
  const camera = new Camera().orbit(0, -40, 200, 500, 400, 300);
  const draw = (fb) => {
    new PolyRenderer({ near: 'clip' }).render(scene, camera, fb);
    sprite(fb, crate, 4, 4, { semi: 'blend' });
    line(fb, 0, 239, 319, 0, [255, 0, 0], [0, 0, 255]);
    new VectorFont(10).draw(fb, 'HUD', 'center', 200);
  };
  const plain = new Framebuffer15(320, 240);
  draw(plain);
  const checked = new Framebuffer15(320, 240);
  const { meter } = frame(POLY_LIMITS_STRICT, checked, draw);
  eq(hash(checked), hash(plain));
  eq(checked.meter, null); // taken off by end
  ok(meter.primitives > 20);
  eq(hash(plain), '91509150'); // the scene itself, pinned
}

// --- enforced limits (F2) ---
eq(POLY_LIMITS_HARDWARE.polygonSize.mode, 'enforce');
eq(POLY_LIMITS_HARDWARE.screenRange.mode, 'enforce');
eq(POLY_LIMITS_HARDWARE.primitives.mode, 'check');
// polygonSize: an oversized triangle is not drawn (and still reported).
{
  const big = (fb) => triangle(fb, 'flat', v(-500, 0), v(600, 0), v(0, 100));
  const plain = new Framebuffer15(64, 64);
  big(plain);
  ok(plain.pixels.some((p) => p));
  const fb = new Framebuffer15(64, 64);
  const { report } = frame({ polygonSize: { mode: 'enforce', width: 1023, height: 511 } }, fb, big);
  ok(fb.pixels.every((p) => p === 0));
  eq(report[0].message, 'triangle 1100x100 (at most 1023x511), not drawn');
}
// screenRange: corners are clamped, as if drawn at the edge of the range.
{
  const fb = new Framebuffer15(64, 64);
  const limits = { screenRange: { mode: 'enforce', min: -1024, max: 1023 } };
  const { report } = frame(limits, fb, (f) =>
    triangle(f, 'flat', { ...v(-2000, 0), r: 255 }, v(40, 0), v(40, 60)),
  );
  const want = new Framebuffer15(64, 64);
  triangle(want, 'flat', { ...v(-1024, 0), r: 255 }, v(40, 0), v(40, 60));
  eq(hash(fb), hash(want));
  eq(report[0].message, 'corner outside -1024..1023 (x -2000..40, y 0..60), clamped');
  // Clamped first, then measured: 2040 wide before, 1064 after, still too wide.
  const both = frame(POLY_LIMITS_HARDWARE, new Framebuffer15(64, 64), (f) =>
    triangle(f, 'flat', v(-2000, 0), v(40, 0), v(40, 60)),
  );
  eq(
    both.report.find((r) => r.rule === 'polygonSize').message,
    'triangle 1064x60 (at most 1023x511), not drawn',
  );
}
// primitives: past the budget, nothing more is drawn (the last ones first).
{
  const fb = new Framebuffer15(64, 64);
  const { report, meter } = frame({ primitives: { mode: 'enforce', limit: 2 } }, fb, (f) => {
    f.clear(0); // 1
    triangle(f, 'flat', { ...v(0, 0), r: 255 }, v(10, 0), v(0, 10)); // 2
    triangle(f, 'flat', { ...v(20, 20), r: 255 }, v(30, 20), v(20, 30)); // dropped
    sprite(f, tex, 40, 40); // dropped
    f.rect(50, 0, 4, 4, 1); // dropped
    f.dim(); // dropped
    line(f, 0, 63, 63, 63, [255, 255, 255]); // dropped
    transformSprite(f, tex, 40, 10); // dropped
    new PixelFont(FONT_3X5).draw(f, 'A', 0, 50); // dropped
    new VectorFont(8).draw(f, 'A', 20, 50); // dropped
  });
  eq(meter.primitives, 13);
  eq(meter.dropped, 11);
  eq(report, [
    { rule: 'primitives', count: 13, message: '13 primitives (budget 2), 11 not drawn' },
  ]);
  const want = new Framebuffer15(64, 64);
  triangle(want, 'flat', { ...v(0, 0), r: 255 }, v(10, 0), v(0, 10));
  eq(hash(fb), hash(want));
  // A turned sprite is two triangles: with budget for only one, neither is drawn (half a
  // sprite would show a seam), and both count.
  const half = new Framebuffer15(64, 64);
  const one = frame({ primitives: { mode: 'enforce', limit: 1 } }, half, (f) =>
    transformSprite(f, tex, 30, 30),
  );
  eq([one.meter.primitives, one.meter.dropped], [2, 1]);
  eq(hash(half), hash(new Framebuffer15(64, 64)));
  // A clear past the budget is not drawn either.
  const late = new Framebuffer15(8, 8);
  frame({ primitives: { mode: 'enforce', limit: 1 } }, late, (f) => {
    triangle(f, 'flat', { ...v(0, 0), r: 255 }, v(8, 0), v(0, 8));
    f.clear(0x7fff);
  });
  ok(late.pixels[0] !== 0x7fff && late.pixels[63] === 0);
}

// --- the hardware quad split ---
{
  const checker = polyTexture(
    16,
    16,
    Uint8Array.from({ length: 256 }, (_, i) => 1 + (((i >> 2) ^ (i >> 6)) & 1)),
    [
      [250, 250, 250],
      [20, 20, 20],
    ],
  );
  // One textured quad seen from a slant: corners in order round the face.
  const geo = new Geometry(
    [
      [-200, 0, 0],
      [200, 0, 0],
      [200, 0, 600],
      [-200, 0, 600],
    ],
    [{ idx: [0, 1, 2, 3], normal: [0, -1, 0], uv: [0, 0, 16, 0, 16, 16, 0, 16] }],
  );
  const scene = new Scene();
  scene.add(new Mesh(geo, { map: checker, lit: false }));
  const camera = new Camera();
  camera.position.set(0, -120, -150);
  camera.lookAt(0, 0, 300);
  const draw = (quadSplit) => {
    const fb = new Framebuffer15(320, 240);
    const r = new PolyRenderer({ quadSplit });
    r.render(scene, camera, fb);
    return { fb, r };
  };
  const fan = draw('fan'),
    hw = draw('hardware');
  ok(hash(fan.fb) !== hash(hw.fb)); // the other diagonal: the texture swims the other way
  eq(fan.r.drawn, 1);
  eq(hw.r.drawn, 1);
  // The same as two triangles 0-1-3 and 1-3-2 drawn by hand.
  const uv = [
    [0, 0],
    [16, 0],
    [16, 16],
    [0, 16],
  ];
  const c = geo.positions.map(([x, y, z], k) => {
    const p = hw.r.project(x, y, z);
    return { x: p.x, y: p.y, r: 128, g: 128, b: 128, u: uv[k][0], v: uv[k][1] };
  });
  const want = new Framebuffer15(320, 240);
  triangle(want, 'texture-shaded', c[0], c[1], c[3], checker);
  triangle(want, 'texture-shaded', c[1], c[3], c[2], checker);
  eq(hash(hw.fb), hash(want));
  throws(() => new PolyRenderer({ quadSplit: 'zigzag' }), /quad split/);
}

// --- misuse ---
throws(() => new HardwareCheck({}).end(), /without begin/);

console.log(`PASS poly-limits (${checks} checks)`);
