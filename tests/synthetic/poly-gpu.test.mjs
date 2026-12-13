// poly (experimental) GPU console: drawing through video memory (PolyConsole, VirtualGpu)
// gives the same pixels as drawing straight into a Framebuffer15, and adds what VRAM
// makes possible: color tables changed between primitives, the mask bit, fill and copy,
// display areas, copy-on-write snapshots. Synthetic data only.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import {
  Framebuffer15,
  HardwareCheck,
  POLY_LIMITS_STRICT,
  PixelFont,
  rgb15,
  triangle,
  sprite,
  transformSprite,
  line,
  polyline,
  quad2d,
  polyTexture,
  directTexture,
  subTexture,
  semiTexture,
  VramLayout,
  Mesh,
  Scene,
  Camera,
  PolyRenderer,
  boxGeometry,
} from '@rosie-engine/poly';
import { PolyConsole, VirtualGpu, GpuVram, vramPicture } from '@rosie-engine/poly/console';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (fn, re) => (assert.throws(fn, re), checks++);
const px = (fb, x, y) => fb.pixels[y * fb.width + x];

// A small seeded generator for the random scenes.
let seed = 12345;
const rnd = (n) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) % n;

// Textures of every depth, a window of one and a semi-transparent copy.
const t4 = polyTexture(
  16,
  16,
  Uint8Array.from({ length: 256 }, (_, i) => (i * 7) % 6),
  [
    [250, 40, 40],
    [40, 250, 40],
    [40, 40, 250],
    [250, 250, 40],
    [200, 200, 200],
  ],
  { semi: [3] },
);
const t8 = polyTexture(
  32,
  32,
  Uint8Array.from({ length: 1024 }, (_, i) => (i * 13) % 40),
  Array.from({ length: 39 }, (_, i) => [i * 6, 255 - i * 6, (i * 40) & 255]),
);
const t15 = directTexture(
  8,
  8,
  Uint16Array.from({ length: 64 }, (_, i) => (i % 9 ? rgb15(i * 4, 100, 255 - i * 4) : 0)),
);
const raw = [t4, t8, t15, subTexture(t8, 8, 8, 16, 16), semiTexture(t4)];

// A console with the textures placed and uploaded; `placed` match `raw` one to one.
function consoleWith(o = {}) {
  const pc = new PolyConsole(o);
  const layout = pc.layout();
  const placed = raw.map((t) => layout.place(t));
  for (const t of placed) pc.gpu.upload(t);
  return { pc, placed, layout };
}

const MODES = ['flat', 'gouraud', 'texture', 'texture-shaded', 'texture-fog', 'blend', 'add'];
const SEMIS = [undefined, 'blend', 'add', 'subtract', 'quarter'];
const vtx = () => ({
  x: rnd(360) - 20,
  y: rnd(280) - 20,
  r: rnd(256),
  g: rnd(256),
  b: rnd(256),
  u: rnd(40),
  v: rnd(40),
  fr: rnd(256),
  fg: rnd(256),
  fb: rnd(256),
});

// One random frame's drawing as a list of calls on (fb, textures).
function randomFrame(n) {
  const calls = [];
  for (let i = 0; i < n; i++) {
    const kind = rnd(9),
      t = rnd(raw.length),
      semi = SEMIS[rnd(SEMIS.length)],
      [a, b, c, d] = [vtx(), vtx(), vtx(), vtx()],
      x = rnd(340) - 10,
      y = rnd(260) - 10,
      color = [rnd(256), rnd(256), rnd(256)],
      [w, h, angle, scale] = [rnd(80), rnd(60), rnd(4096), 3000 + rnd(9000)];
    if (kind < 3) {
      const mode = MODES[rnd(MODES.length)];
      calls.push((fb, T) => triangle(fb, mode, a, b, c, T[t], semi));
    } else if (kind === 3)
      calls.push((fb, T) => sprite(fb, T[t], x, y, { semi, flipX: !!(x & 1) }));
    else if (kind === 4)
      calls.push((fb, T) => transformSprite(fb, T[t], x, y, { angle, scaleX: scale }));
    else if (kind === 5) calls.push((fb) => line(fb, a.x, a.y, b.x, b.y, color, [0, 255, 0], semi));
    else if (kind === 6)
      calls.push((fb) =>
        polyline(
          fb,
          [
            [a.x, a.y],
            [b.x, b.y],
            [c.x, c.y],
          ],
          color,
          semi,
        ),
      );
    else if (kind === 7)
      calls.push((fb, T) => quad2d(fb, [a, b, c, d], 'texture', T[t], semi, 'hardware'));
    else calls.push((fb) => fb.rect(x, y, w, h, rgb15(...color), semi));
  }
  return calls;
}

// --- the two paths give the same pixels ---
{
  const font = new PixelFont();
  for (let frame = 0; frame < 30; frame++) {
    const { pc, placed } = consoleWith({ double: frame % 2 === 1 });
    const calls = randomFrame(60);
    const direct = new Framebuffer15(320, 240);
    direct.clear(rgb15(10, 20, 30));
    direct.setClip(4, 6, 300, 220);
    for (const call of calls) call(direct, raw);
    direct.dim(0, 0, 50, 50);
    font.draw(direct, 'HELLO 42', 10, 200, { color: [255, 255, 0] });
    const fb = pc.begin();
    fb.clear(rgb15(10, 20, 30));
    fb.setClip(4, 6, 300, 220);
    for (const call of calls) call(fb, placed);
    fb.dim(0, 0, 50, 50);
    font.draw(fb, 'HELLO 42', 10, 200, { color: [255, 255, 0] });
    pc.end();
    eq(fnv32(pc.render()), fnv32(direct.toRgba()), `random frame ${frame}`);
  }
}

// --- a rendered scene, with the hardware check on ---
{
  // Double buffered, as the strict check assumes for pictures up to 256 rows.
  const { pc, placed } = consoleWith({ double: true });
  const build = (tex) => {
    const scene = new Scene();
    scene.background = rgb15(20, 20, 60);
    scene.lights = [{ direction: [1, -2, 1], color: [220, 220, 220] }];
    for (let i = 0; i < 12; i++) {
      const m = new Mesh(boxGeometry(80, 80, 80), { map: tex[i % 3] });
      m.position.set(((i % 4) - 2) * 120, 0, Math.trunc(i / 4) * 140);
      m.rotation.y = i * 300;
      scene.add(m);
    }
    return scene;
  };
  const cam = new Camera();
  cam.orbit(0, 0, 100, 700, 300, 200);
  const direct = new Framebuffer15(320, 240);
  new PolyRenderer().render(build(raw), cam, direct);
  const fb = pc.begin();
  const check = new HardwareCheck(POLY_LIMITS_STRICT);
  check.begin(fb);
  const renderer = new PolyRenderer();
  renderer.render(build(placed), cam, fb);
  const found = check.end();
  pc.end();
  eq(fnv32(pc.render()), fnv32(direct.toRgba()));
  ok(renderer.drawn > 0 && fb.triangles > 0);
  eq(found, []);
}

// --- VRAM: upload packing, write, read, fill, copy ---
{
  const v = new GpuVram();
  const l = new VramLayout();
  const p4 = l.place(t4),
    p8 = l.place(t8),
    pd = l.place(t15);
  v.upload(p4);
  v.upload(p8);
  v.upload(pd);
  // Four 4-bit texels a unit, lowest first; two 8-bit; direct texels as they are.
  const r4 = p4.vram,
    r8 = p8.vram;
  const u4 = v.read(r4.x, r4.y, 1, 1)[0];
  eq([u4 & 15, (u4 >> 4) & 15, (u4 >> 8) & 15, u4 >> 12], Array.from(t4.texels.slice(0, 4)));
  const u8 = v.read(r8.x, r8.y, 1, 1)[0];
  eq([u8 & 255, u8 >> 8], Array.from(t8.texels.slice(0, 2)));
  eq(Array.from(v.read(pd.vram.x, pd.vram.y, 8, 1)), Array.from(t15.texels.slice(0, 8)));
  eq(Array.from(v.read(r4.clutX, r4.clutY, 16, 1)), Array.from(t4.clut));
  throws(() => v.upload(t4), /no VRAM place/);
  throws(() => v.write(1020, 0, 8, 1, new Uint16Array(8)), /outside VRAM/);
  throws(() => v.write(0, 0, 2, 2, [1, 2, 3]), /3 units for 2x2/);
  // Copy onto an overlapping place comes out as if read first.
  v.write(100, 400, 4, 1, [1, 2, 3, 4]);
  v.copy(100, 400, 101, 400, 4, 1);
  eq(Array.from(v.read(100, 400, 5, 1)), [1, 1, 2, 3, 4]);
  v.copy(101, 400, 100, 400, 4, 1);
  eq(Array.from(v.read(100, 400, 5, 1)), [1, 2, 3, 4, 4]);
  v.fill(0, 500, 1024, 12, 0x7fff);
  eq(v.read(1023, 511, 1, 1)[0], 0x7fff);
  // The debug view: 1024 x 512, 4-bit textures as gray index levels.
  const pic = vramPicture(v, l.areas);
  eq(pic.length, 1024 * 512 * 4);
  const o = (r4.y * 1024 + r4.x) * 4;
  eq([pic[o], pic[o + 1], pic[o + 3]], [(u4 & 15) * 17, (u4 & 15) * 17, 255]);
}

// --- a color table written between primitives shows from the next one ---
{
  const { pc, placed } = consoleWith();
  const t = placed[0],
    c = t.vram;
  const fb = pc.begin();
  fb.clear(0);
  sprite(fb, t, 0, 0);
  // A new table: every color index draws white.
  pc.gpu.write(c.clutX, c.clutY, 16, 1, [0, ...new Array(15).fill(0x7fff)]);
  sprite(fb, t, 20, 0);
  pc.end();
  const at = (x, y) => pc.gpu.read(x, y, 1, 1)[0];
  const first = Array.from({ length: 16 }, (_, x) => at(x, 1)),
    second = Array.from({ length: 16 }, (_, x) => at(20 + x, 1));
  ok(first.some((p) => p !== 0x7fff && p !== 0));
  ok(second.every((p) => p === 0x7fff || p === 0));
  // The direct path never looks at VRAM: the same placed texture draws its own table.
  const direct = new Framebuffer15(40, 20);
  sprite(direct, t, 0, 0);
  eq(px(direct, 0, 1), first[0]);
}

// --- a copy into a color table or texture area shows from the next primitive ---
{
  const { pc, placed } = consoleWith();
  const t = placed[0],
    c = t.vram,
    d = placed[2],
    at = (x, y) => pc.gpu.read(x, y, 1, 1)[0];
  // A white table and a block of direct-color red, somewhere free, to copy from.
  pc.gpu.write(0, 500, 16, 1, [0, ...new Array(15).fill(0x7fff)]);
  pc.gpu.fill(0, 400, 8, 8, rgb15(255, 0, 0));
  const fb = pc.begin();
  fb.clear(0);
  sprite(fb, t, 0, 0);
  sprite(fb, d, 0, 30);
  pc.gpu.copy(0, 500, c.clutX, c.clutY, 16, 1);
  pc.gpu.copy(0, 400, d.vram.x, d.vram.y, 8, 8);
  sprite(fb, t, 20, 0);
  sprite(fb, d, 20, 30);
  pc.end();
  const row = (x0, y) => Array.from({ length: 8 }, (_, x) => at(x0 + x, y));
  ok(
    row(0, 1).some((p) => p !== 0x7fff && p !== 0),
    'before the copy: its own colors',
  );
  ok(
    row(20, 1).every((p) => p === 0x7fff || p === 0),
    'after: the copied table',
  );
  ok(row(0, 30).some((p) => p !== rgb15(255, 0, 0)));
  eq(row(20, 30), new Array(8).fill(rgb15(255, 0, 0)), 'after: the copied texels');
}

// --- restore during a frame drops the open draw area ---
{
  const { pc, placed } = consoleWith();
  const fb0 = pc.begin();
  fb0.clear(rgb15(0, 0, 200));
  pc.end();
  const s = pc.snapshot(),
    before = pc.gpu.read(0, 0, 1024, 512);
  const fb = pc.begin();
  fb.clear(rgb15(255, 255, 255));
  sprite(fb, placed[0], 0, 0);
  pc.restore(s);
  eq(fb.gpu, null, 'the old draw area is closed');
  sprite(fb, placed[0], 10, 10); // drawing on it reaches nothing
  pc.gpu.end();
  ok(
    pc.gpu.read(0, 0, 1024, 512).every((u, i) => u === before[i]),
    'VRAM as saved',
  );
  // The next frame opens normally.
  const again = pc.begin();
  again.clear(rgb15(0, 255, 0));
  pc.end();
  eq(pc.gpu.read(0, 0, 1, 1)[0], rgb15(0, 255, 0));
}

// --- VRAM commands on the picture being drawn ---
{
  const pc = new PolyConsole({ width: 64, height: 64 });
  const fb = pc.begin();
  fb.clear(rgb15(255, 0, 0));
  // A VRAM fill over part of the open picture: drawing goes on from it.
  pc.gpu.fill(0, 0, 8, 8, rgb15(0, 255, 0));
  eq(px(fb, 3, 3), rgb15(0, 255, 0));
  eq(px(fb, 9, 9), rgb15(255, 0, 0));
  fb.rect(4, 4, 8, 8, rgb15(0, 0, 255), 'add');
  eq(px(fb, 5, 5), rgb15(0, 255, 255));
  // Render to texture: copy part of the picture to free VRAM and read it there.
  pc.gpu.copy(0, 0, 512, 0, 16, 16);
  eq(pc.gpu.read(517, 5, 1, 1)[0], rgb15(0, 255, 255));
  // The fill ignores the clip rectangle (the era's GPU fill); rect keeps to it.
  fb.setClip(32, 32, 8, 8);
  fb.fill(0, 0, 4, 4, rgb15(255, 255, 255));
  fb.rect(40, 40, 4, 4, 1);
  eq(px(fb, 1, 1), rgb15(255, 255, 255));
  eq(px(fb, 41, 41), rgb15(255, 0, 0));
  pc.end();
  eq(pc.gpu.read(1, 1, 1, 1)[0], rgb15(255, 255, 255));
  throws(() => pc.gpu.begin(1000, 0, 64, 64), /outside VRAM/);
  throws(() => pc.gpu.setDisplay(0, 0, 0, 10), /display area 0x10/);
}

// --- the mask bit ---
{
  const pc = new PolyConsole({ width: 32, height: 32 });
  const red = rgb15(255, 0, 0),
    blue = rgb15(0, 0, 255);
  let fb = pc.begin();
  fb.clear(0);
  pc.gpu.setMask(true, false); // what is drawn now is masked
  fb.rect(0, 0, 16, 32, red);
  pc.gpu.setMask(false, true); // masked pixels are kept
  fb.rect(8, 0, 16, 32, blue);
  triangle(
    fb,
    'flat',
    { x: 0, y: 0, r: 0, g: 255, b: 0 },
    { x: 31, y: 0, r: 0, g: 255, b: 0 },
    {
      x: 0,
      y: 31,
      r: 0,
      g: 255,
      b: 0,
    },
  );
  pc.gpu.flush(); // settles the triangle's mask before reading the picture directly
  eq(px(fb, 2, 20), red, 'masked: the triangle left it');
  eq(px(fb, 12, 20), red, 'masked: blue left it');
  eq(px(fb, 20, 20), blue);
  pc.end();
  // VRAM holds the bit in bit 15; the picture shows the color only.
  eq(pc.gpu.read(2, 20, 1, 1)[0], red | 0x8000);
  eq(pc.gpu.read(20, 20, 1, 1)[0], blue);
  const rgba = pc.render();
  eq([rgba[(20 * 32 + 2) * 4], rgba[(20 * 32 + 2) * 4 + 2]], [255, 0]);
  // The bits carry to the next frame; a semi-transparent rectangle mixes only the rest.
  pc.gpu.setMask(false, true);
  fb = pc.begin();
  fb.rect(0, 0, 32, 32, blue, 'add');
  pc.gpu.flush();
  eq(px(fb, 2, 20), red);
  eq(px(fb, 20, 20), blue);
  // A fill ignores the mask and clears it; then drawing reaches those pixels again.
  fb.fill(0, 0, 32, 16, 0);
  fb.rect(0, 0, 32, 32, blue);
  pc.gpu.flush();
  eq(px(fb, 2, 2), blue);
  eq(px(fb, 2, 20), red);
  pc.end();
  eq(pc.gpu.read(2, 2, 1, 1)[0], blue);
}

// --- double pictures and the display area ---
{
  const pc = new PolyConsole({ width: 16, height: 16, double: true });
  eq(pc.pictures, [
    { x: 0, y: 0, w: 16, h: 16 },
    { x: 0, y: 16, w: 16, h: 16 },
  ]);
  for (const [i, c] of [rgb15(255, 0, 0), rgb15(0, 255, 0), rgb15(0, 0, 255)].entries()) {
    const fb = pc.begin();
    fb.clear(c);
    pc.end();
    eq(pc.gpu.display.y, i % 2 ? 16 : 0);
    eq(pc.gpu.read(0, pc.gpu.display.y, 1, 1)[0], c);
  }
  eq(pc.render().length, 16 * 16 * 4);
  throws(() => new PolyConsole({ width: 1024, height: 512, double: true }), /do not fit/);
}

// --- snapshots: copy-on-write blocks, pictures left out ---
{
  const { pc, placed } = consoleWith({ double: true });
  const fb = pc.begin();
  fb.clear(rgb15(40, 40, 40));
  sprite(fb, placed[0], 4, 4);
  pc.end();
  const s1 = pc.snapshot();
  eq(JSON.parse(JSON.stringify(s1)), s1);
  eq(s1.gpu.blocks.length, 128);
  // The two 320 x 240 pictures fill blocks 0..4 of rows 0..6 (and part of row 7).
  eq(s1.gpu.blocks[0], null);
  eq(s1.gpu.blocks[6 * 16 + 4], null);
  ok(s1.gpu.blocks[7 * 16] !== null, 'a block only partly picture is kept');
  // The next snapshot copies the block of the color table it changed, no other.
  const c = placed[0].vram;
  pc.gpu.write(c.clutX, c.clutY, 1, 1, [0]);
  const s2 = pc.snapshot();
  const changed = s2.gpu.blocks.filter((b, i) => b !== s1.gpu.blocks[i]);
  eq(changed.length, 1);
  // Restore: VRAM, display and mask come back; the texture cache reads VRAM again.
  const before = pc.gpu.read(0, 0, 1024, 512);
  pc.gpu.setMask(true, true);
  pc.gpu.fill(512, 256, 256, 256, 0x1234);
  pc.gpu.write(c.clutX, c.clutY, 1, 1, [5]);
  pc.restore(s2);
  const after = pc.gpu.read(0, 0, 1024, 512);
  ok(after.every((u, i) => u === before[i]));
  eq(pc.gpu.snapshot().maskSet, undefined);
  const copy = new PolyConsole({ double: true });
  copy.restore(JSON.parse(JSON.stringify(s2)));
  eq(copy.snapshot().gpu.blocks.slice(0, 40), s2.gpu.blocks.slice(0, 40));
  throws(() => copy.restore({ ...s2, version: 2 }), /newer than this engine/);
  throws(() => copy.restore({ ...s2, next: 2 }), /picture 2/);
  throws(() => copy.restore({ ...s2, gpu: { ...s2.gpu, blocks: [] } }), /GPU snapshot blocks/);
  // keepPictures keeps them.
  const keep = new PolyConsole({ keepPictures: true });
  keep.begin().clear(rgb15(255, 255, 255));
  keep.end();
  const ks = keep.snapshot();
  ok(Array.isArray(ks.gpu.blocks[0]) && ks.gpu.blocks[0][0] === 0x7fff);
  eq(ks.gpu.blocks[127], 0, 'an all-zero block is stored as 0');
  // Settings are written only when not the default.
  const g = new VirtualGpu();
  g.dither = false;
  g.setMask(true, false);
  const gs = g.snapshot();
  eq([gs.maskSet, gs.maskCheck, gs.dither], [true, undefined, false]);
}

console.log(`PASS poly-gpu (${checks} checks)`);
