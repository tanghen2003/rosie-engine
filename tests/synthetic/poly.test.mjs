// poly (experimental): fixed-point geometry, the 15-bit rasterizer and its six modes, the
// ordering table, the view's culling, shapes, rigid figures, grid maps and the pixel font.
// Synthetic scenes only; a final scene's picture hash pins the whole pipeline.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import {
  ONE,
  apply,
  mul,
  rotation,
  sin12,
  cos12,
  Framebuffer15,
  rgb15,
  triangle,
  polyTexture,
  OrderingTable,
  Vector3,
  Object3D,
  Group,
  Mesh,
  Geometry,
  boxGeometry,
  planeGeometry,
  fanGeometry,
  discGeometry,
  Scene,
  Camera,
  PolyRenderer,
  gridMesh,
  GridMap,
  PixelFont,
  FONT_3X5,
  PolyScreen,
} from '@rosie-engine/poly';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const throws = (fn, re) => (assert.throws(fn, re), checks++);
const v = (x, y, r = 0, g = 0, b = 0, u = 0, w = 0) => ({ x, y, r, g, b, u, v: w });
const count = (fb, color) => fb.pixels.reduce((n, p) => n + (p === color ? 1 : 0), 0);

// --- PolyMath ---
const I = [ONE, 0, 0, 0, ONE, 0, 0, 0, ONE];
eq(rotation(0, 0, 0), I);
eq(mul(I, rotation(300, 200, 100)), rotation(300, 200, 100));
eq([sin12(0), cos12(0), sin12(1024), cos12(2048)], [0, ONE, ONE, -ONE]);
eq(apply(rotation(0, 1024, 0), 100, 0, 0), [0, 0, -100]); // a quarter turn about y
eq(apply(rotation(1024, 0, 0), 0, 100, 0), [0, 0, 100]);
const out = [9, 9, 9];
eq(apply(I, 1, 2, 3, out) === out && out, [1, 2, 3]);

// --- Framebuffer15 ---
eq(rgb15(255, 255, 255), 0x7fff);
eq(rgb15(8, 16, 24), 1 | (2 << 5) | (3 << 10));
throws(() => new Framebuffer15(0, 4), /framebuffer size/);
throws(() => new Framebuffer15(4, 1.5), /framebuffer size/);
const fb = new Framebuffer15(16, 8);
fb.clear(rgb15(255, 0, 0));
eq([...fb.toRgba().slice(0, 4)], [255, 0, 0, 255]);
fb.pixels[1] = rgb15(0, 8, 255);
eq([...fb.toRgba().slice(4, 8)], [0, 8, 255, 255]);
fb.dim();
eq(fb.pixels[0], 15);
eq([fb.triangles, fb.filled], [0, 0]);

// --- triangle: flat fill, clipping, degenerate shapes ---
const BLACK = 0;
const W = rgb15(248, 248, 248);
fb.clear(BLACK);
triangle(fb, 'flat', v(0, 0, 248, 248, 248), v(8, 0), v(0, 8));
// Rows 0..7 of a right triangle: 8, 7, ... 1 pixels.
eq([count(fb, W), fb.filled, fb.triangles], [36, 36, 1]);
fb.clear(BLACK);
triangle(fb, 'flat', v(0, 8, 248, 248, 248), v(8, 0, 248, 248, 248), v(0, 0, 248, 248, 248)); // corners in any order
eq(count(fb, W), 36);
fb.clear(BLACK);
triangle(fb, 'flat', v(-20, -20, 248, 248, 248), v(80, -20), v(-20, 80)); // covers it all
eq(count(fb, W), 16 * 8);
fb.clear(BLACK);
triangle(fb, 'flat', v(0, 3, 248), v(9, 3), v(4, 3)); // no height
triangle(fb, 'flat', v(0, 20, 248), v(9, 20), v(4, 30)); // below
triangle(fb, 'flat', v(20, 0, 248), v(30, 0), v(25, 7)); // right of the picture
triangle(fb, 'flat', v(3, 0, 248), v(3, 7), v(3, 4)); // no width
// The last two have rows on the picture, so they count as drawn, but fill nothing.
eq([count(fb, BLACK), fb.triangles, fb.filled], [16 * 8, 2, 0]);
throws(() => triangle(fb, 'nope', v(0, 0), v(1, 0), v(0, 1)), /poly mode nope/);
throws(() => triangle(fb, 'texture', v(0, 0), v(1, 0), v(0, 1)), /needs a texture/);

// --- gouraud: blended and dithered ---
fb.clear(BLACK);
const q = (mode, a, b, c, d, tex) => (
  triangle(fb, mode, a, b, c, tex),
  triangle(fb, mode, a, c, d, tex)
);
q('gouraud', v(0, 0, 0, 0, 0), v(16, 0, 248, 0, 0), v(16, 8, 248, 0, 0), v(0, 8, 0, 0, 0));
const red = (x, y) => fb.pixels[y * 16 + x] & 31;
eq(red(0, 0), 0);
eq(red(15, 0) >= 28, true);
eq(
  fb.pixels.every((p) => p >> 5 === 0),
  true,
); // only red
// Ordered dithering: an 8-bit level on a 5-bit step (104 = 13 * 8) mixes 12 and 13.
fb.clear(BLACK);
q('gouraud', v(0, 0, 104, 0, 0), v(16, 0, 104, 0, 0), v(16, 8, 104, 0, 0), v(0, 8, 104, 0, 0));
eq(new Set(fb.pixels).size, 2);
eq(fb.pixels[0] !== fb.pixels[1] || fb.pixels[0] !== fb.pixels[4], true);

// --- textures ---
throws(() => polyTexture(3, 4, new Uint8Array(12), []), /powers of two/);
throws(() => polyTexture(4, 3, new Uint8Array(12), []), /powers of two/);
throws(() => polyTexture(0, 4, new Uint8Array(0), []), /powers of two/);
throws(() => polyTexture(4, 4, new Uint8Array(15), []), /15 texels/);
throws(() => polyTexture(4, 4, new Uint8Array(16), new Array(256).fill([0, 0, 0])), /at most 255/);
// A 4x4 checker of indexes 1 and 2, with index 0 (transparent) in one corner.
const texels = new Uint8Array(16).map((_, i) => 1 + (((i >> 2) ^ i) & 1));
texels[0] = 0;
const tex = polyTexture(4, 4, texels, [
  [248, 0, 0],
  [0, 0, 0],
]);
eq([tex.shift, tex.clut[1], tex.clut[2]], [2, 31, 1]); // black becomes 1 so it still draws
fb.clear(W);
q(
  'texture',
  v(0, 0, 0, 0, 0, 0, 0),
  v(4, 0, 0, 0, 0, 4, 0),
  v(4, 4, 0, 0, 0, 4, 4),
  v(0, 4, 0, 0, 0, 0, 4),
  tex,
);
eq(fb.pixels[0], W); // transparent texel
eq([fb.pixels[1], fb.pixels[2], fb.pixels[16]], [1, 31, 1]);
// Coordinates wrap: a 16-wide span over u 0..16 repeats the 4-texel row four times.
fb.clear(W);
q(
  'texture',
  v(0, 0, 0, 0, 0, 0, 0),
  v(16, 0, 0, 0, 0, 16, 0),
  v(16, 1, 0, 0, 0, 16, 1),
  v(0, 1, 0, 0, 0, 0, 1),
  tex,
);
eq([...fb.pixels.slice(4, 8)], [W, 1, 31, 1]);
// texture-shaded: 128 leaves the texel, 64 halves it, 255 doubles it up to full.
for (const [light, want] of [
  [128, 31],
  [64, 15],
  [255, 31],
]) {
  fb.clear(BLACK);
  q(
    'texture-shaded',
    ...[
      [0, 0, 0, 0],
      [4, 0, 4, 0],
      [4, 4, 4, 4],
      [0, 4, 0, 4],
    ].map(([x, y, u, w]) => v(x, y, light, light, light, u, w)),
    tex,
  );
  assert.ok(Math.abs((fb.pixels[2] & 31) - want) <= 1, `light ${light}`);
  checks++;
}
eq(fb.pixels[0], BLACK);

// --- semi-transparency ---
fb.clear(rgb15(200, 100, 0));
q('blend', v(0, 0, 0, 100, 200), v(16, 0), v(16, 8), v(0, 8));
eq(fb.pixels[5], ((rgb15(200, 100, 0) >> 1) & 0x3def) + ((rgb15(0, 100, 200) >> 1) & 0x3def));
fb.clear(rgb15(200, 100, 0));
q('add', v(0, 0, 200, 100, 200), v(16, 0), v(16, 8), v(0, 8));
eq(fb.pixels[5], 31 | (24 << 5) | (25 << 10)); // red stops at full (25 + 25), green 12 + 12

// --- OrderingTable ---
throws(() => new OrderingTable(0, 2), /buckets/);
throws(() => new OrderingTable(4, -1), /zShift/);
const ot = new OrderingTable(4, 4);
ot.add(0, 'near');
ot.add(20, 'mid-a');
ot.add(20, 'mid-b');
ot.add(1e6, 'far'); // clamped into the last bucket
ot.add(-5, 'nearest'); // clamped into the first
eq([ot.size, ot.count], [4, 5]);
const order = [];
ot.draw((p) => order.push(p));
eq(order, ['far', 'mid-a', 'mid-b', 'near', 'nearest']);
ot.clear();
eq(ot.count, 0);

// --- scene graph ---
eq(new Vector3().set(1, 2, 3), new Vector3(1, 2, 3));
const root = new Group(),
  child = new Object3D(),
  grandchild = new Object3D();
root.add(child);
child.add(grandchild);
throws(() => root.add(root), /its own child/);
const names = [];
root.name = 'root';
child.name = 'child';
grandchild.name = 'grandchild';
root.traverse((o) => names.push(o.name));
eq(names, ['root', 'child', 'grandchild']);
const other = new Group().add(grandchild); // taken from its parent
eq([child.children.length, grandchild.parent === other], [0, true]);
other.remove(grandchild, child); // child was never there
eq([other.children.length, grandchild.parent], [0, null]);
// A child moves and turns with its parent: a quarter turn of yaw takes +x to -z.
root.position.set(10, 0, 0);
root.rotation.y = 1024;
child.position.set(100, 0, 0);
child.add(grandchild);
grandchild.position.set(0, -5, 0);
root.updateWorld();
eq(
  [child.positionWorld, grandchild.positionWorld],
  [
    [10, 0, -100],
    [10, -5, -100],
  ],
);
child.scale.set(ONE * 2, ONE, ONE); // scales its own children's offsets along its x
grandchild.position.set(3, 0, 0);
root.updateWorld();
eq(grandchild.positionWorld, [10, 0, -106]);

// --- geometry ---
throws(() => new Geometry([[0, 0, 0]], [{ idx: [0, 0], normal: [0, -1, 0] }]), /2 corners/);
throws(() => new Geometry([[0, 0, 0]], [{ idx: [0, 0, 1], normal: [0, -1, 0] }]), /not there/);
const box = boxGeometry(40, 20, 40);
eq(
  [box.positions.length, box.faces.length, box.positions[0], box.positions[6]],
  [8, 6, [-20, -20, 20], [20, 0, -20]],
);
eq(boxGeometry(4, 10, 4, { origin: 'top' }).positions[4][1], 10);
eq(boxGeometry(4, 10, 4, { origin: 'center' }).positions[0][1], -5);
const sided = boxGeometry(4, 4, 4, {
  sides: ['top', 'south'],
  uv: { top: [0, 0, 8, 0, 8, 8, 0, 8] },
});
eq([sided.faces.length, sided.faces[0].uv?.length, sided.faces[1].uv], [2, 8, undefined]);
const merged = planeGeometry(10, 10).merge(planeGeometry(4, 4, 8, 8));
eq([merged.positions.length, merged.faces[1].idx, merged.faces[1].uv[4]], [8, [4, 5, 6, 7], 8]);
eq(
  fanGeometry(
    [0, 0],
    [
      [10, 0],
      [0, 10],
      [-10, 0],
    ],
  ).faces.length,
  2,
);
eq(fanGeometry([0, 0], []).faces.length, 0);
throws(() => discGeometry(10, 2), /disc of 2/);
const disc = discGeometry(64, 4);
eq([disc.faces.length, disc.positions[1], disc.positions[2]], [4, [64, 0, 0], [0, 0, -64]]);

// --- camera and scene ---
throws(() => new Camera({ focal: 0 }), /focal 0/);
throws(() => new Camera({ near: 1.5 }), /near 1.5/);
const cam = new Camera({ focal: 64 });
eq([cam.lookAt(1, 2, 3).target, cam.focal, cam.near], [new Vector3(1, 2, 3), 64, 32]);
cam.orbit(0, 0, 0, 200, 1024); // straight down
eq([cam.position, cam.target], [new Vector3(0, -200, 0), new Vector3(0, 0, 0)]);
cam.orbit(100, 0, 0, 200, 0, 1024); // level, looking east
eq(cam.position, new Vector3(-100, 0, 0));
const sc = new Scene();
eq([sc.background, sc.ambient, sc.lights, sc.fog], [0, [128, 128, 128], [], null]);

// --- renderer ---
const view = new Framebuffer15(64, 48);
const r = new PolyRenderer();
const look = new Camera({ focal: 64 }).orbit(0, 0, 0, 200, 1024);
const at = (x, y) => view.pixels[y * 64 + x];
const unlit = (color, extra = {}) => ({ color, lit: false, ...extra });
const RED = rgb15(248, 0, 0),
  GREEN = rgb15(0, 248, 0);
// From straight above, a box shows its top only; double-sided, every face.
let world = new Scene().add(new Mesh(box, unlit([248, 0, 0])));
r.render(world, look, view);
eq([r.faces, r.drawn, at(32, 24), at(0, 0)], [6, 1, RED, 0]);
eq(r.project(50, 0, 0), { x: 48, y: 24, z: 200 });
eq(r.project(0, -190, 0).z, -1); // nearer than near
world = new Scene().add(new Mesh(box, unlit([248, 0, 0], { doubleSided: true })));
r.render(world, look, view);
eq(r.drawn, 6);
// Dropped: too near, off the picture, hidden.
const near = new Mesh(planeGeometry(40, 40), unlit([248, 0, 0]));
near.position.y = -190;
const far = new Mesh(planeGeometry(40, 40), unlit([248, 0, 0]));
far.position.x = 5000;
const hidden = new Group().add(new Mesh(planeGeometry(40, 40), unlit([248, 0, 0])));
hidden.visible = false;
r.render(new Scene().add(near, far, hidden), look, view);
eq([r.faces, r.drawn, at(32, 24)], [2, 0, 0]);
// Ground meshes draw first in order; sorted faces draw over them, the nearest last.
const raised = (y, color, extra) => {
  const m = new Mesh(planeGeometry(20, 20), unlit(color, extra));
  m.position.y = y;
  return m;
};
r.render(
  new Scene().add(
    raised(-100, [248, 0, 0]),
    raised(0, [0, 248, 0]),
    raised(0, [0, 0, 248], { ground: true }),
  ),
  look,
  view,
);
eq(at(32, 24), RED);
r.render(
  new Scene().add(
    raised(0, [248, 0, 0], { ground: true }),
    raised(0, [0, 248, 0], { ground: true }),
  ),
  look,
  view,
);
eq(at(32, 24), GREEN);
// Background null keeps the picture.
view.clear(5);
const keep = new Scene();
keep.background = null;
r.render(keep, look, view);
eq(at(0, 0), 5);
// Light: the top of a box in full light, its south face in ambient light only.
const lit = new Scene().add(new Mesh(box, { color: [248, 248, 248] }));
lit.ambient = [64, 64, 64];
lit.lights = [{ direction: [0, -5, 0], color: [64, 64, 64] }];
r.render(lit, new Camera({ focal: 64 }).orbit(0, 0, 0, 200, 512), view);
const GREY = 15 | (15 << 5) | (15 << 10);
eq([r.drawn, view.pixels.includes(0x7fff), view.pixels.includes(GREY)], [2, true, true]);
lit.lights = []; // ambient alone
r.render(lit, look, view);
eq(at(32, 24), GREY);
// Corner colors blend (gouraud).
const shaded = new Geometry(planeGeometry(40, 40).positions, [
  {
    idx: [0, 1, 2, 3],
    normal: [0, -1, 0],
    colors: [
      [248, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
      [248, 0, 0],
    ],
  },
]);
r.render(new Scene().add(new Mesh(shaded, { vertexColors: true, lit: false })), look, view);
eq(new Set(view.pixels).size > 4, true);
// Fog halfway between near and far halves the color; textured faces darken.
const foggy = new Scene().add(new Mesh(planeGeometry(40, 40), { color: [248, 248, 248] }));
foggy.fog = { near: 100, far: 300, color: [0, 0, 0] };
r.render(foggy, look, view);
eq(at(32, 24), GREY);
const fogTex = new Scene().add(new Mesh(planeGeometry(40, 40, 16, 16), { map: tex }));
fogTex.fog = { near: 100, far: 300, color: [0, 0, 0] };
r.render(fogTex, look, view);
eq(Math.max(...view.pixels.map((p) => p & 31)), 15);
// Additive and half blending: one color over what is there, whichever way they face.
view.clear(0);
const glow = new Scene();
glow.background = rgb15(80, 0, 0);
glow.add(
  new Mesh(
    fanGeometry(
      [0, 0],
      [
        [30, -30],
        [-30, -30],
      ],
    ),
    { color: [80, 0, 0], blending: 'add' },
  ),
);
r.render(glow, look, view);
eq(at(32, 30) & 31, 20);
glow.children[0].material.blending = 'blend';
r.render(glow, look, view);
eq(at(32, 30) & 31, 10);

// --- GridMap ---
const rows = ['#####', '#..b#', '#.#.#', '#S..#', '#####'];
const legend = {
  '#': { solid: true, tall: true },
  b: { solid: true, tall: false },
  '.': {},
  S: { start: true },
};
const grid = GridMap.fromRows(rows, legend, 4); // cells of 16 units
throws(() => GridMap.fromRows(['##', '#'], legend, 4), /row 1 is 1 wide/);
throws(() => GridMap.fromRows(['#?'], legend, 4), /unknown cell '\?'/);
throws(() => new GridMap(2, 2, [1, 2, 3], 4), /has 3 cells/);
throws(() => new GridMap(0, 2, [], 4), /grid 0x2/);
throws(() => new GridMap(1, 1, [1], -1), /cellShift/);
eq(
  [grid.cols, grid.rows, grid.cellAt(-1, 0), grid.cellAt(5, 0), grid.cellAt(1, 3)],
  [5, 5, null, null, legend.S],
);
eq(grid.cellUnder(16 * 3 + 2, 16 * 1 + 15), legend.b);
eq(
  grid.find((c) => !!c.start),
  { col: 1, row: 3 },
);
eq(
  grid.find((c) => c === 'none'),
  null,
);
const solid = (c) => (c ? !!c.solid : true);
const p = { x: 24, y: 56 }; // the middle of the start cell
const steps = (n, dx, dy) => {
  for (let i = 0; i < n; i++) grid.slide(p, dx, dy, 6, solid);
};
steps(1, -10, 0); // into the west wall: flush against it
eq(p, { x: 22, y: 56 });
steps(1, 0, 10); // into the south wall
eq(p, { x: 22, y: 58 });
steps(6, 0, -10); // north up column 1 to the top wall
eq(p, { x: 22, y: 22 });
steps(3, 10, 0); // east along row 1 until the crate
eq(p, { x: 42, y: 22 });
steps(1, 0, 0);
eq(p, { x: 42, y: 22 });
// A move of more than a cell can pass a one-cell wall: callers move less than a cell.
const fast = { x: 24, y: 56 };
grid.slide(fast, 0, -32, 6, solid);
eq(fast.y, 24);
const tall = (c) => (c ? !!c.tall : true);
eq(grid.lineClear(24, 24, 24, 56, tall), true); // down column 1
eq(grid.lineClear(24, 56, 56, 24, tall, 2), false); // through the pillar at (2, 2)
eq(grid.lineClear(24, 24, 56, 56, tall, 2), false);
eq(grid.lineClear(24, 24, 56, 56, tall), true); // samples 128 apart miss 16-unit cells
eq(grid.lineClear(24, 24, 56, 24, tall, 2), true); // the crate is not tall
eq(grid.lineClear(24, 24, 56, 24, solid, 2), false);
eq(grid.rayLength(24, 56, 0, 1000, tall, 2), 39); // east along row 3 to the wall at x 64
eq(grid.rayLength(24, 24, 0, 20, tall), 20); // short enough to stop before anything

// --- PixelFont ---
const font = new PixelFont();
eq([font.width, font.height, font.textWidth('AB', 2), font.textWidth('')], [3, 5, 14, 0]);
eq(Object.keys(FONT_3X5).length > 40, true);
throws(() => new PixelFont({}), /no glyphs/);
throws(() => new PixelFont({ A: '#. ###' }), /all as wide/);
throws(() => new PixelFont({ A: '#x #.' }), /rows of/);
throws(() => new PixelFont({ A: '## ##', B: '### ###' }), /not 2x2/);
const page = new Framebuffer15(16, 8);
page.clear(BLACK);
font.draw(page, 'I', 1, 1, { scale: 1, color: W, shadow: null });
eq([page.pixels[1 * 16 + 1], page.pixels[1 * 16 + 4], count(page, W)], [W, BLACK, 9]);
page.clear(BLACK);
font.draw(page, '?', 0, 0, { scale: 1, color: W }); // not in the font: a space
eq(count(page, BLACK), 16 * 8);
page.clear(BLACK);
font.draw(page, 'I', 'center', 0, { scale: 1, color: W, shadow: 5 }); // 3 wide, centered at 6
eq([page.pixels[6], page.pixels[9 + 16]], [W, 5]); // the top bar's shadow sticks out right
page.clear(BLACK);
font.draw(page, 'HI', -2, -3); // scale 2, clipped at the edges
eq(
  page.pixels.some((x) => x !== BLACK),
  true,
);
throws(() => font.draw(page, 'A', 0, 0, { scale: 0 }), /text scale 0/);
const custom = new PixelFont({ A: '#. .#' });
page.clear(BLACK);
custom.draw(page, 'AB', 0, 0, { scale: 1, color: W, shadow: null }); // B: a space
eq([count(page, W), page.pixels[0], page.pixels[17]], [2, W, W]);

// --- gridMesh and sight fans ---
const BLOCK = { color: [200, 0, 0] },
  SIDE = { color: [100, 0, 0] },
  TILE = { color: [0, 0, 200], ground: true };
const small = GridMap.fromRows(['#.', '.x'], { '#': 'block', '.': 'floor', x: 'hole' }, 6);
const level = gridMesh(small, 64, (cell) =>
  cell === 'block'
    ? { height: 32, top: BLOCK, side: SIDE }
    : cell === 'floor'
      ? { height: 0, top: TILE }
      : null,
);
eq(
  level.children.map((m) => [m.material, m.geometry.faces.length]),
  [
    [BLOCK, 1],
    [SIDE, 4],
    [TILE, 2],
  ],
);
eq(level.children[0].geometry.positions[0], [0, -32, 0]);
// Two blocks side by side hide the sides between them; the top's material serves the sides.
const pair = gridMesh(GridMap.fromRows(['##'], { '#': 1 }, 6), 64, () => ({
  height: 10,
  top: BLOCK,
  topUv: [0, 0, 1, 0, 1, 1, 0, 1],
  sideUv: [0, 0, 1, 0, 1, 1, 0, 1],
}));
eq([pair.children.length, pair.children[0].geometry.faces.length], [1, 2 + 6]);
throws(() => grid.sightFan(24, 56, 0, 0, 1000, 0, tall), /0 rays/);
eq(grid.sightFan(24, 56, 0, 0, 1000, 1, tall, 2), [
  [63, 56],
  [63, 56],
]);
eq(grid.sightFan(24, 56, 0, 1024, 20, 2, tall).length, 3);

// --- rect ---
const panel = new Framebuffer15(16, 8);
panel.clear(0);
panel.rect(-2, -2, 4, 4, 7);
panel.rect(14, 6, 9, 9, 7);
panel.rect(20, 0, 4, 4, 7); // off the picture
eq([count(panel, 7), panel.pixels[0], panel.pixels[17], panel.pixels[2]], [8, 7, 7, 0]);

// --- PolyScreen and a whole scene, hashed ---
const screen = new PolyScreen(64, 48);
const stage = new Scene();
stage.background = rgb15(8, 8, 24);
stage.ambient = [70, 70, 90];
stage.lights = [{ direction: [1, -3, -2], color: [60, 60, 50] }];
stage.fog = { near: 150, far: 260, color: [8, 8, 24] };
const floorMesh = new Mesh(planeGeometry(128, 128, 16, 16), { map: tex, ground: true });
const light = new Mesh(discGeometry(30, 8), { color: [40, 40, 20], blending: 'add', ground: true });
const crate = new Mesh(boxGeometry(20, 24, 20), { color: [90, 60, 40] });
crate.position.set(0, 0, 20);
const figure = new Group();
const leg = new Mesh(boxGeometry(4, 20, 4, { origin: 'top' }), { color: [100, 100, 100] });
leg.position.set(0, -20, 0);
const torso = new Mesh(boxGeometry(12, 10, 8, { origin: 'top' }), { color: [60, 80, 120] });
torso.position.set(0, -30, 0);
figure.add(leg, torso);
figure.position.set(-20, 0, 0);
stage.add(floorMesh, light, crate, figure);
const camera = new Camera({ focal: 64 });
const pic = new PolyRenderer({ buckets: 256, zShift: 1 });
function scene(frame) {
  camera.orbit(frame, 0, 0, 160, 660, frame * 20);
  figure.rotation.y = frame * 64;
  leg.rotation.x = frame * 40;
  leg.scale.y = ONE - frame * 256;
  pic.render(stage, camera, screen.fb);
  font.draw(screen.fb, 'POLY', 'center', 38, { scale: 1 });
  return fnv32(screen.render());
}
const hashes = [0, 1, 2, 3].map(scene);
eq(new Set(hashes).size, 4);
eq([0, 1, 2, 3].map(scene), hashes); // the same pictures again
eq(screen.render().length, 64 * 48 * 4);
eq(hashes[0].toString(16), 'd5811608'); // change only after a deliberate change to how poly draws

console.log(`PASS poly (${checks} checks)`);
