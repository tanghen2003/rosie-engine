// 3D with quads: faces as commands, light added to textures, order, culling, sprites,
// viewports, textures cut out of a mapped one, and quads far larger than the picture.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  Billboard,
  Camera,
  Geometry,
  Group,
  Mesh,
  Scene,
  boxGeometry,
  cylinderGeometry,
  directTexture,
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
  SpriteBuffer,
  bakeTextures,
  floorPlane,
  loadTextures,
  paletteCode,
  planeChar,
  quad,
  quadColor,
} from '@rosie-engine/quad';

const P = (x, y) => ({ x, y });
const W = 160,
  H = 120;
let seed = 5;
const rand = (n) => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % n;
};
const channels = (c) => [c & 31, (c >> 5) & 31, (c >> 10) & 31];
const noise = (w, h) => ({
  w,
  h,
  texels: Uint16Array.from({ length: w * h }, () => 0x8000 | rand(32768)),
});
const solid = (c) => ({ w: 8, h: 8, texels: new Uint16Array(64).fill(c) });
const pixel = (fb, x, y) => fb.pixels[y * fb.width + x];
// An upright w x h rectangle facing south, centered on its origin.
const wall = (w, h) =>
  new Geometry(
    [
      [-w / 2, -h / 2, 0],
      [w / 2, -h / 2, 0],
      [w / 2, h / 2, 0],
      [-w / 2, h / 2, 0],
    ],
    [{ idx: [0, 1, 2, 3], normal: [0, 0, -1] }],
  );
// Looks north from (0, 0, 0): a point at depth 256 lands a pixel a unit from the middle.
const ahead = () => {
  const c = new Camera({ focal: 256, near: 32 });
  c.position.set(0, 0, 0);
  return c.lookAt(0, 0, 256);
};
const at = (o, x, y, z) => (o.position.set(x, y, z), o);
// Draws objects (or a scene) and gives the picture and the renderer.
const draw = (what, { camera = ahead(), renderer = new QuadRenderer(), before, ...o } = {}) => {
  const scene = what instanceof Scene ? what : new Scene().add(...what);
  const chip = new QuadProcessor(W, H);
  loadTextures(chip.vram, scene);
  chip.begin();
  before?.(chip);
  renderer.render(scene, camera, chip, o);
  chip.end();
  return { fb: chip.shown, renderer, chip };
};

// A face is its corners, projected, with the whole texture on them.
{
  const tex = noise(16, 8);
  const { fb, renderer, chip } = draw([at(new QuadMesh(wall(40, 20), tex), 10, 4, 256)]);
  const want = new SpriteBuffer(W, H);
  quad(want, tex, [P(70, 54), P(110, 54), P(110, 74), P(70, 74)]);
  assert.deepEqual(fb.pixels, want.pixels);
  assert.deepEqual([renderer.faces, renderer.drawn, chip.commands], [1, 1, 1]);
  // A triangle's last two corners are the same.
  const tri = new Geometry(wall(40, 20).positions, [{ idx: [0, 1, 2], normal: [0, 0, -1] }]);
  want.clear();
  quad(want, tex, [P(60, 50), P(100, 50), P(100, 70), P(100, 70)]);
  assert.deepEqual(draw([at(new QuadMesh(tri, tex), 0, 0, 256)]).fb.pixels, want.pixels);
}

// Light is added to a texture; plain faces take the color itself.
{
  const texel = quadColor(128, 64, 240); // 16, 8, 30
  const middle = (mesh, set = {}) => {
    const scene = Object.assign(new Scene(), set).add(at(mesh, 0, 0, 256));
    return channels(pixel(draw(scene).fb, 80, 60));
  };
  const face = (material, tex = solid(texel)) => new QuadMesh(wall(40, 20), tex, material);
  for (const [ambient, want] of [
    [128, [16, 8, 30]],
    [255, [31, 23, 31]],
    [0, [0, 0, 14]],
    [64, [8, 0, 22]],
  ])
    assert.deepEqual(
      middle(face({}), { ambient: [ambient, ambient, ambient] }),
      want,
      `${ambient}`,
    );
  const dark = { ambient: [0, 0, 0] };
  assert.deepEqual(middle(face({ lit: false }), dark), [16, 8, 30]);
  const lights = [{ direction: [0, 0, -1], color: [128, 255, 0] }];
  assert.deepEqual(middle(face({}), { ...dark, lights }), [16, 23, 14]);
  assert.deepEqual(middle(face({ calc: 'half' }), { ambient: [192, 128, 128] }), [12, 4, 15]);
  // Plain.
  assert.deepEqual(middle(face({ color: [200, 100, 8] }, null)), [25, 12, 1]);
  assert.deepEqual(middle(new Mesh(wall(40, 20), { color: [200, 100, 8] })), [25, 12, 1]);
  const geo = wall(64, 20);
  geo.faces[0].colors = [0, 1, 1, 0].map((k) => [k * 255, 64, 128]);
  const { fb } = draw([at(new QuadMesh(geo, null, { vertexColors: true }), 0, 0, 256)]);
  assert.deepEqual(channels(pixel(fb, 48, 60)), [0, 8, 16]);
  assert.deepEqual(channels(pixel(fb, 112, 60)), [31, 8, 16]);
  const half = channels(pixel(fb, 80, 60))[0];
  assert.ok(half === 15 || half === 16);
  // Fog: textures lose light, plain faces take its color.
  const fog = { near: 10, far: 20, color: [248, 0, 80] };
  assert.deepEqual(middle(face({}), { fog }), [0, 0, 14]);
  assert.deepEqual(middle(face({ fog: false }), { fog }), [16, 8, 30]);
  assert.deepEqual(middle(face({}, null), { fog }), [31, 0, 10]);
  // Numbers into the color memory are drawn as they are.
  const banked = { w: 8, h: 8, texels: new Uint8Array(64).fill(3), colors: 16 };
  const mesh = face({ bank: paletteCode(32, { priority: 2 }) }, banked);
  const lit = draw(Object.assign(new Scene(), dark).add(at(mesh, 0, 0, 256)));
  assert.equal(pixel(lit.fb, 80, 60), paletteCode(35, { priority: 2 }));
}

// Mixing: half-transparent faces are lit, shadows halve what is below, mesh leaves gaps.
{
  const back = at(new QuadMesh(wall(60, 60), solid(quadColor(248, 0, 0))), 0, 0, 300);
  const over = (tex, material) =>
    draw([back, at(new QuadMesh(wall(20, 20), tex, material), 0, 0, 256)]).fb;
  const blue = solid(quadColor(0, 0, 240));
  // The wall is upright, so no pixel is drawn twice.
  assert.deepEqual(channels(pixel(over(blue, { calc: 'blend' }), 80, 60)), [15, 0, 15]);
  for (const tex of [blue, null]) {
    const fb = over(tex, { calc: 'shadow', color: [255, 10, 10] });
    assert.deepEqual(channels(pixel(fb, 80, 60)), [15, 0, 0]);
  }
  const fb = over(blue, { mesh: true });
  assert.deepEqual(
    [pixel(fb, 80, 60), pixel(fb, 81, 60)].map((c) => channels(c)[2]),
    [30, 0],
  );
}

// Far faces first, however the scene lists them; ground before all; drawAt among them.
{
  const [red, green, blue] = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
  ].map((c) => quadColor(...c));
  const card = (c, z, m = {}) => at(new QuadMesh(wall(80, 80), solid(c), m), 0, 0, z);
  const top = (list, o) => pixel(draw(list, o).fb, 80, 60);
  assert.equal(top([card(red, 200), card(green, 400), card(blue, 300)]), red);
  assert.equal(top([card(red, 200, { ground: true }), card(green, 400)]), green);
  const two = [card(red, 200, { ground: true }), card(blue, 400, { ground: true })];
  assert.equal(top(two), blue, 'ground in scene order');
  const renderer = new QuadRenderer();
  const spot = (chip) => chip.polygon(blue, [P(70, 50), P(90, 50), P(90, 70), P(70, 70)]);
  for (const [z, want] of [
    [100, blue],
    [300, red],
  ]) {
    renderer.drawAt(z, spot);
    assert.equal(top([card(red, 200)], { renderer }), want);
  }
  renderer.drawAt(100, spot);
  renderer.clearQueue();
  assert.equal(top([card(red, 200)], { renderer }), red);
  assert.throws(() => renderer.drawAt(0.5, spot), /depth/);
}

// What is left out, and why.
{
  const tex = solid(0xffff);
  const card = (x, z, m) => at(new QuadMesh(wall(40, 40), tex, m), x, 0, z);
  const turned = (m) => {
    const c = card(0, 256, m);
    c.rotation.y = 2048;
    return c;
  };
  const counts = (...list) => {
    const { renderer: r, chip } = draw(list);
    assert.equal(chip.commands, r.drawn);
    return [r.faces, r.drawn, r.backFaces, r.nearFaces, r.offPicture];
  };
  assert.deepEqual(counts(turned()), [1, 0, 1, 0, 0]);
  assert.deepEqual(counts(turned({ doubleSided: true })), [1, 1, 0, 0, 0]);
  assert.deepEqual(counts(card(0, 20)), [1, 0, 0, 1, 0]);
  assert.deepEqual(counts(card(900, 256)), [1, 0, 0, 0, 1]);
  const hidden = card(0, 256);
  hidden.visible = false;
  assert.deepEqual(counts(hidden), [0, 0, 0, 0, 0]);
  // Corners 2560 pixels out are past the limit, 1920 are not.
  const huge = (size) => at(new QuadMesh(wall(size, size), tex), 0, 0, 32);
  assert.deepEqual(counts(huge(480)), [1, 1, 0, 0, 0]);
  assert.deepEqual(counts(huge(640)), [1, 0, 0, 0, 1]);
}

// Sprites: a whole texture upright, from its foot or its center.
{
  const tex = noise(8, 8);
  const want = new QuadProcessor(W, H);
  want.vram.load(tex);
  const check = (sprite, a, c, o = {}) => {
    want.begin();
    want.scaled(tex, a, c, o);
    want.end();
    const { fb, renderer } = draw([at(sprite, 0, 0, 512)]);
    assert.deepEqual(fb.pixels, want.shown.pixels);
    assert.equal(renderer.drawn, 1);
  };
  check(new QuadSprite(tex, 40, 64), P(70, 28), P(89, 59));
  check(new QuadSprite(tex, 40, 64, {}, 'center'), P(70, 44), P(89, 75));
  const left = new QuadSprite(tex, 40, 64);
  left.flipX = true;
  check(left, P(70, 28), P(89, 59), { flipX: true });
  const scene = new Scene().add(at(new QuadSprite(solid(0xffff), 40, 40), 0, 0, 256));
  scene.fog = { near: 0, far: 256, color: [0, 0, 0] };
  scene.ambient = [0, 0, 0];
  assert.deepEqual(channels(pixel(draw(scene).fb, 80, 50)), [15, 15, 15]);
  const { renderer } = draw([
    at(new QuadSprite(tex, 9, 9), 0, 0, 8),
    at(new QuadSprite(tex, 9, 9), 9999, 0, 500),
  ]);
  assert.deepEqual([renderer.nearFaces, renderer.offPicture], [1, 1]);
}

// A viewport keeps to its rectangle and centers on it; the chip's own origin and clip
// rectangle change nothing and stay.
{
  const wallAhead = () => [at(new QuadMesh(wall(400, 400), solid(0xffff)), 0, 0, 256)];
  const viewport = { x: 20, y: 10, w: 50, h: 40 };
  const before = (chip) => (chip.setOrigin(33, 7), chip.setClip(1, 2, 3, 4));
  const { fb, chip } = draw(wallAhead(), { viewport, before });
  assert.deepEqual(chip.origin, P(33, 7));
  assert.deepEqual(chip.clip, { x: 1, y: 2, w: 3, h: 4 });
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      assert.equal(pixel(fb, x, y) !== 0, x >= 20 && x < 70 && y >= 10 && y < 50);
  const dot = draw([at(new QuadMesh(wall(2, 2), solid(0xffff)), 0, 0, 256)], { viewport });
  assert.ok(pixel(dot.fb, 45, 30));
  assert.deepEqual(draw(wallAhead(), { before }).fb.pixels, draw(wallAhead()).fb.pixels);
}

// What quads cannot do is said, not drawn wrong.
{
  const tex = solid(0xffff),
    map = directTexture(8, 8, new Uint16Array(64).fill(5));
  assert.throws(() => draw([new Billboard(map, 8, 8)]), /QuadSprite/);
  assert.throws(() => draw([new Mesh(wall(8, 8), { map })]), /QuadMesh/);
  assert.throws(() => draw([new Mesh(wall(8, 8), { blending: 'add' })]), /QuadMesh/);
  assert.throws(() => draw([new QuadMesh(boxGeometry(8, 8, 8), [tex])]), /1 textures for 6 faces/);
  const fog = { near: 1, far: 2, color: [0, 0, 0], mode: 'mix' };
  assert.throws(() => draw(Object.assign(new Scene(), { fog })), /mix fog/);
  assert.throws(() => new QuadRenderer({ divide: 'half' }), /divide half/);
  const chip = new QuadProcessor(W, H);
  chip.begin();
  chip.setOrigin(4, 4);
  const scene = new Scene().add(at(new QuadMesh(wall(8, 8), tex), 0, 0, 256));
  assert.throws(() => new QuadRenderer().render(scene, ahead(), chip), /not loaded/);
  assert.deepEqual(chip.origin, P(4, 4), 'put back after an error');
}

// Cutting a mapped texture up.
{
  const texels = Uint16Array.from({ length: 1024 }, (_, i) => i + 1);
  const map = directTexture(32, 32, texels);
  const part = (x, y) => 0x8000 | texels[(y & 31) * 32 + (x & 31)];
  const cut = (uv, tex = map, idx = uv.length === 6 ? [0, 1, 2] : [0, 1, 2, 3]) => {
    const geo = wall(8, 8);
    return bakeTextures(new Geometry(geo.positions, [{ idx, normal: [0, 0, -1], uv }]), tex);
  };
  const box = (x, y, w, h) => [x, y, x + w, y, x + w, y + h, x, y + h];
  const texel = (b, x, y) => b.textures[0].texels[y * b.textures[0].w + x];
  // A tile comes out texel for texel, also past the edge, where the map repeats.
  for (const [x, y] of [
    [8, 4],
    [24, 20],
  ]) {
    const b = cut(box(x, y, 16, 16));
    assert.deepEqual([b.textures[0].w, b.textures[0].h, b.count, b.bytes], [16, 16, 1, 512]);
    for (let j = 0; j < 16; j++)
      for (let i = 0; i < 16; i++) assert.equal(texel(b, i, j), part(x + i, y + j));
  }
  // Mirrored, turned, widened to 8, and a triangle.
  assert.equal(texel(cut([16, 0, 0, 0, 0, 16, 16, 16]), 0, 0), part(15, 0));
  assert.equal(texel(cut([0, 16, 0, 0, 16, 0, 16, 16]), 0, 0), part(0, 15));
  const narrow = cut(box(0, 0, 4, 4));
  assert.deepEqual([narrow.textures[0].w, narrow.textures[0].h], [8, 4]);
  assert.deepEqual(
    [0, 1, 2, 7].map((i) => texel(narrow, i, 0)),
    [0, 0, 1, 3].map((x) => part(x, 0)),
  );
  const tri = cut([0, 0, 16, 0, 16, 16]);
  assert.equal(tri.textures[0].h, 22, 'as high as its longest side');
  assert.equal(texel(tri, 0, 21), part(15, 15), 'the bottom row is one point');
  assert.deepEqual(
    [cut(box(0, 0, 2000, 900)).textures[0]].map((t) => [t.w, t.h]),
    [[504, 255]],
  );
  assert.throws(() => cut([0, 0], map), /2 coordinates/);
  // Few colors make 4-bit textures with one table; the same parts share one.
  const art = polyTexture(
    16,
    16,
    Uint8Array.from({ length: 256 }, (_, i) => (i >> 4) & 15),
    Array.from({ length: 15 }, (_, i) => [i * 8, 255 - i * 8, 80]),
  );
  const uv = { top: box(0, 0, 16, 8), east: box(0, 8, 16, 8), west: box(0, 8, 16, 8) };
  const b = bakeTextures(boxGeometry(16, 16, 16, { uv }), art);
  // The faces in the box's order: top, bottom, south, east, west, north.
  const [top, bottom, , east, west] = b.textures;
  assert.equal(b.count, 2);
  assert.equal(b.bytes, 2 * 64 + 32);
  assert.ok(top && east && east === west && top !== east && bottom === null);
  assert.equal(top.table, east.table);
  assert.equal(top.texels[0], 0, 'transparent stays');
  assert.equal(east.table[east.texels[0]], 0x8000 | art.clut[8]);
}

// A floor under the same camera: a point on the ground shows the map's pixel under it.
{
  // 64 blocks of 32 x 32 pixels, each a color of its own.
  const map = { width: 32, height: 32, size: 8, chars: new Uint32Array(1024) };
  for (let i = 0; i < 1024; i++) map.chars[i] = planeChar(((i >> 7) << 3) | ((i & 31) >> 2));
  const cells = { colors: 256, pixels: new Uint8Array(64 * 64) };
  cells.pixels.forEach((_, i) => (cells.pixels[i] = 1 + (i >> 6)));
  const unit = new PlaneUnit(W, H),
    renderer = new QuadRenderer();
  for (let i = 1; i <= 64; i++) unit.colors[i] = i * 400;
  const shown = (i) => new Uint32Array(unit.render(null).buffer)[i];
  const names = new Map();
  for (let i = 1; i <= 64; i++) {
    unit.back = unit.colors[i];
    names.set(shown(0), i);
  }
  unit.back = 0;
  let seen = 0;
  for (let k = 0; k < 200; k++) {
    const size = 1 + rand(3);
    const camera = new Camera({ focal: 100 + rand(200) });
    camera.orbit(rand(500), 0, -rand(500), 250 + rand(300), 150 + rand(700), rand(4096));
    renderer.setCamera(camera, W, H);
    unit.setRotation(0, { map, cells, priority: 1, ...floorPlane(camera, W, H, { unit: size }) });
    const picture = new Uint32Array(unit.render(null).buffer);
    for (let n = 0; n < 60; n++) {
      const col = rand(40) - 20,
        row = rand(40) - 20;
      const at = renderer.project((col * 32 + 16) * size, 0, -(row * 32 + 16) * size);
      if (at.z < 0 || at.x < 0 || at.x >= W || at.y < 0 || at.y >= H) continue;
      // Near the horizon a pixel covers more ground than a block.
      if ((at.z * at.z) / (-camera.position.y * camera.focal) > 8 * size) continue;
      seen++;
      const want = 1 + ((row & 7) << 3) + (col & 7);
      assert.equal(names.get(picture[at.y * W + at.x]), want, `camera ${k}, block ${col},${row}`);
    }
  }
  assert.ok(seen > 200, `${seen} points`);
  // Level, the horizon is in the middle; from the ground there is nothing to see.
  const level = new Camera();
  level.position.set(0, -100, 0);
  level.lookAt(0, -100, 500);
  const rows = floorPlane(level, W, H).lineScale;
  assert.ok(rows.slice(0, 61).every((r) => r === null) && rows.slice(61).every((r) => r > 0));
  level.position.set(0, 0, 0);
  level.lookAt(0, 0, 500);
  assert.ok(floorPlane(level, W, H).lineScale.every((r) => r === null));
  assert.throws(() => floorPlane(level, W, H, { unit: 0 }), /floor unit 0/);
}

// A quad partly in view draws what it would draw in a picture that holds all of it.
{
  seed = 77;
  const big = new SpriteBuffer(400, 400),
    small = new SpriteBuffer(90, 70);
  const arts = [noise(16, 16), { w: 8, h: 8, texels: new Uint8Array(64).fill(1), colors: 16 }];
  for (let i = 0; i < 400; i++) {
    const corner = () => P(rand(400), rand(400));
    const c = [corner(), corner(), corner(), corner()];
    const shade = () => [rand(32), rand(32), rand(32)];
    const calc = ['replace', 'half', 'blend', 'shadow'][rand(4)];
    const o = {
      calc,
      ...(calc === 'shadow' || rand(2) ? {} : { gouraud: [0, 0, 0, 0].map(shade) }),
    };
    big.pixels.fill(0xbdef);
    small.pixels.fill(0xbdef);
    small.resetHole();
    if (i % 3 === 0) small.setHole(20, 20, 30, 20);
    const tex = arts[i & 1];
    quad(big, tex, c, o);
    quad(
      small,
      tex,
      c.map((p) => P(p.x - 150, p.y - 160)),
      o,
    );
    for (let y = 0; y < 70; y++)
      for (let x = 0; x < 90; x++) {
        const hole = small.hole && x >= 20 && x < 50 && y >= 20 && y < 40;
        const want = hole ? 0xbdef : pixel(big, x + 150, y + 160);
        if (pixel(small, x, y) !== want) assert.fail(`quad ${i} at ${x},${y}`);
      }
  }
}

// A lit scene of every kind draws the same pixels on every engine.
{
  seed = 2024;
  const scene = new Scene();
  scene.ambient = [70, 60, 90];
  scene.lights = [
    { direction: [-2, -3, -1], color: [150, 140, 100] },
    { direction: [3, -1, 0], color: [0, 40, 90] },
  ];
  scene.fog = { near: 500, far: 1500, color: [20, 30, 60] };
  const map = polyTexture(
    32,
    32,
    Uint8Array.from({ length: 1024 }, () => 1 + rand(15)),
    Array.from({ length: 15 }, () => [rand(256), rand(256), rand(256)]),
  );
  const round = (g) => new QuadMesh(g, bakeTextures(g, map).textures);
  const floor = new QuadMesh(planeGeometry(1200, 1200), noise(64, 64), { ground: true });
  const group = new Group().add(
    at(new QuadMesh(boxGeometry(120, 120, 120), noise(16, 16)), -150, 0, 0),
    at(round(sphereGeometry(80, 10, 8)), 40, -90, 60),
    at(round(cylinderGeometry(40, 160, 8)), 190, 0, -40),
    at(
      new QuadMesh(sphereGeometry(50), null, { color: [220, 120, 60], calc: 'blend' }),
      60,
      -80,
      -120,
    ),
    at(new QuadSprite(noise(16, 24), 60, 90, { mesh: true }), -40, 0, -140),
  );
  group.rotation.y = 300;
  scene.add(floor, group);
  const camera = new Camera().orbit(0, -60, 0, 620, 300, 200);
  const { fb, renderer } = draw(scene, { camera, renderer: new QuadRenderer({ divide: 'table' }) });
  assert.ok(renderer.drawn > 60 && renderer.backFaces > 60);
  const hash = createHash('sha256').update(fb.toRgba()).digest('hex').slice(0, 16);
  assert.equal(hash, '7733d62c2e95f0dd', 'scene hash');
}
console.log('PASS quad renderer: faces, light, order, culling, sprites, viewports, textures');
