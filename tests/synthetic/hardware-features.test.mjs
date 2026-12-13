// 0.14.0: SNES windows (spans, logic, main/sub masks, color window, HDMA) and NES
// sprite-0 hit. Synthetic tiles and colors only.
import assert from 'node:assert/strict';
import {
  VirtualSnesPpu,
  SnesRenderer,
  LAYER,
  encodeTile,
  mapEntry,
  rgb15,
} from '@rosie-engine/snes';
import { VirtualPpu, PpuRenderer, NesConsole, nesSpriteOverflow } from '@rosie-engine/nes';
import { useNesRender2d } from '@rosie-engine/nes/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);

const RED = rgb15(248, 0, 0),
  BLUE = rgb15(0, 0, 248),
  GREEN = rgb15(0, 248, 0),
  WHITE = 0x7fff;

// BG1 solid red over a blue backdrop; BG2 solid green behind it.
function snesScene() {
  const ppu = new VirtualSnesPpu();
  ppu.mode = 1;
  ppu.writeCgram(0, [BLUE]);
  ppu.writeCgram(1, [RED]);
  ppu.writeCgram(2, [GREEN]);
  ppu.bg[0].tilemap = 0x400;
  ppu.bg[0].chars = 0x2000;
  ppu.bg[1].tilemap = 0x800;
  ppu.bg[1].chars = 0x3000;
  ppu.writeVram(0x2000 + 16, encodeTile(new Array(64).fill(1), 4));
  ppu.writeVram(0x3000 + 16, encodeTile(new Array(64).fill(2), 4));
  ppu.fillVram(0x400, 0x400, mapEntry(1));
  ppu.fillVram(0x800, 0x400, mapEntry(1));
  ppu.mainScreen = LAYER.BG1 | LAYER.BG2;
  return ppu;
}
function colors(ppu) {
  const c = new Uint16Array(ppu.width * ppu.height);
  new SnesRenderer().render(ppu, new Uint8ClampedArray(ppu.width * ppu.height * 4), { colors: c });
  return (x, y) => c[y * ppu.width + x];
}

// ---- SNES windows ----
{
  const plain = snesScene();
  const before = JSON.stringify(plain.snapshot());
  eq(colors(plain)(100, 10), RED, 'no window: BG1 in front');
  ok(!('window' in plain.snapshot()), 'unused windows stay out of snapshots');

  const ppu = snesScene();
  ppu.window.spans[0] = { left: 50, right: 99 };
  ppu.window.layers[0].w1 = true;
  ppu.window.main = LAYER.BG1;
  let at = colors(ppu);
  eq([at(49, 0), at(50, 0), at(99, 0), at(100, 0)], [RED, GREEN, GREEN, RED], 'BG1 cut inside');

  ppu.window.layers[0].w1Invert = true;
  at = colors(ppu);
  eq([at(49, 0), at(50, 0), at(100, 0)], [GREEN, RED, GREEN], 'inverted: cut outside');

  // Two windows combined.
  ppu.window.layers[0].w1Invert = false;
  ppu.window.spans[1] = { left: 80, right: 149 };
  ppu.window.layers[0].w2 = true;
  const logic = (l) => {
    ppu.window.layers[0].logic = l;
    const f = colors(ppu);
    return [60, 90, 120, 200].map((x) => (f(x, 0) === GREEN ? 1 : 0));
  };
  eq(logic('or'), [1, 1, 1, 0], 'or');
  eq(logic('and'), [0, 1, 0, 0], 'and');
  eq(logic('xor'), [1, 0, 1, 0], 'xor');
  eq(logic('xnor'), [0, 1, 0, 1], 'xnor');

  // Masking applies per screen: BG1 masked on the sub screen only leaves the main as is.
  ppu.window.main = 0;
  ppu.window.sub = LAYER.BG1;
  eq(colors(ppu)(90, 0), RED, 'sub-screen mask does not touch the main screen');

  // Snapshots carry windows and restore them.
  const snap = JSON.parse(JSON.stringify(ppu.snapshot()));
  const copy = snesScene();
  copy.restore(snap);
  eq(copy.window, ppu.window, 'restored');
  copy.restore(JSON.parse(before));
  eq(copy.window.layers[0].w1, false, 'a snapshot without windows turns them off');
}
{
  // Color window: clip to black inside, and prevent math outside.
  const ppu = snesScene();
  ppu.mainScreen = LAYER.BG1;
  ppu.window.spans[0] = { left: 0, right: 127 };
  ppu.window.layers[5].w1 = true;
  ppu.window.clip = 'inside';
  let at = colors(ppu);
  eq([at(10, 5), at(200, 5)], [0, RED], 'clipped to black inside the color window');

  ppu.window.clip = 'never';
  ppu.colorMath.layers = LAYER.BG1;
  ppu.fixedColor = rgb15(0, 0, 248);
  ppu.window.prevent = 'outside';
  at = colors(ppu);
  eq([at(10, 5), at(200, 5)], [RED | BLUE, RED], 'math only inside');
  ppu.window.prevent = 'always';
  eq(colors(ppu)(10, 5), RED, 'always prevents');
  ppu.window.clip = 'always';
  ppu.window.prevent = 'never';
  eq(colors(ppu)(200, 5), BLUE, 'clip then math: black + fixed color');
}
{
  // HDMA moves a window per line: an iris that widens down the screen.
  const ppu = snesScene();
  ppu.window.layers[0].w1 = true;
  ppu.window.main = LAYER.BG1;
  ppu.setHdma([
    { line: 0, target: 'window', window: 0, left: 1, right: 0 },
    { line: 10, target: 'window', window: 0, left: 120, right: 135 },
    { line: 20, target: 'window', window: 0, left: 100, right: 155 },
  ]);
  const at = colors(ppu);
  eq([at(110, 5), at(110, 15), at(125, 15), at(110, 25)], [RED, RED, GREEN, GREEN], 'per line');
  eq(ppu.window.spans[0], { left: 1, right: 0 }, 'HDMA leaves the registers alone');
  assert.throws(
    () => ppu.setHdma([{ line: 0, target: 'window', window: 2, left: 0, right: 1 }]),
    RangeError,
  );
  checks++;
}
{
  // Wide picture: windows reach past x 255.
  const ppu = new VirtualSnesPpu({ width: 400 });
  ppu.writeCgram(0, [WHITE]);
  ppu.window.spans[0] = { left: 300, right: 399 };
  ppu.window.layers[5].w1 = true;
  ppu.window.clip = 'inside';
  const at = colors(ppu);
  eq([at(299, 0), at(350, 0)], [WHITE, 0], 'backdrop clipped past 255');
}

// ---- NES sprite-0 hit ----
function nesScene() {
  const ppu = new VirtualPpu('vertical');
  // Tile 1: a single opaque pixel at (3, 2) in the background table (0).
  ppu.write(0x0010 + 2, [0b00010000]);
  // Tile 2: an opaque sprite row 0 and 1 (pixels 0..7).
  ppu.write(0x0020, [0xff, 0xff]);
  ppu.write(0x2000 + 1 * 32 + 2, [1]); // nametable cell (2, 1) → pixel (19, 10)
  return ppu;
}
{
  const r = new PpuRenderer();
  const out = new Uint8ClampedArray(256 * 240 * 4);
  const system = Array.from({ length: 64 }, (_, i) => [i, i, i]);
  const ppu = nesScene();
  r.render(ppu, system, out);
  eq(r.sprite0Hit, null, 'no sprite 0 over the background');
  ppu.setOamEntries([{ x: 14, y: 8, tile: 2, attr: 0x20, slot: 0 }]); // rows 9-10, behind
  r.render(ppu, system, out);
  eq(r.sprite0Hit, { x: 19, y: 10 }, 'hit even behind the background');
  ppu.setOamEntries([
    { x: 14, y: 8, tile: 0, attr: 0, slot: 0 },
    { x: 14, y: 8, tile: 2, attr: 0, slot: 1 },
  ]);
  r.render(ppu, system, out);
  eq(r.sprite0Hit, null, 'only sprite 0 counts');
  ppu.setOamEntries([{ x: 14, y: 8, tile: 2, attr: 0, slot: 0 }]);
  ppu.mask.showBackground = false;
  r.render(ppu, system, out);
  eq(r.sprite0Hit, null, 'background off: no hit');
  ppu.mask.showBackground = true;
  // In the left 8 pixels with background clipping on: no hit.
  ppu.write(0x2000 + 1 * 32 + 2, [0]);
  ppu.write(0x2000 + 1 * 32 + 0, [1]); // pixel (3, 10)
  ppu.setOamEntries([{ x: 0, y: 8, tile: 2, attr: 0, slot: 0 }]);
  r.render(ppu, system, out);
  eq(r.sprite0Hit, { x: 3, y: 10 }, 'left edge, no clipping');
  ppu.mask.backgroundLeft = false;
  r.render(ppu, system, out);
  eq(r.sprite0Hit, null, 'left edge clipped');
}

// ---- NES sprite overflow flag (with the hardware's evaluation bug) ----
{
  const at = (y, n, extra = []) => [
    ...Array.from({ length: n }, (_, i) => ({ x: i * 8, y, tile: 1, attr: 0, slot: i })),
    ...extra.map((e, i) => ({ x: 0, tile: 1, attr: 0, ...e, slot: n + i })),
  ];
  const both = (ppu) => [nesSpriteOverflow(ppu), nesSpriteOverflow(ppu, 'ideal')];
  const ppu = new VirtualPpu('vertical');
  ppu.setOamEntries(at(50, 8));
  eq(both(ppu), [null, null], '8 on a line: no overflow');
  ppu.setOamEntries(at(50, 9));
  eq(both(ppu), [51, 51], 'a 9th sprite on the line (OAM Y 50 covers lines 51-58)');
  // False negative: after 8 found, sprite 8 is off the line, so the bug reads sprite 9's
  // tile byte (0, off the line) as its Y and misses sprite 9, which is on it.
  ppu.setOamEntries(
    at(50, 8, [
      { y: 200, tile: 0 },
      { y: 50, tile: 0 },
    ]),
  );
  eq(both(ppu), [null, 51], 'hardware misses the 10th sprite');
  // False positive: only 8 on the line, but the byte read as sprite 9's Y is its tile, 50.
  ppu.setOamEntries(
    at(50, 8, [
      { y: 200, tile: 0 },
      { y: 200, tile: 50 },
    ]),
  );
  eq(both(ppu), [51, null], 'hardware reads a tile byte as Y');
  // Then sprite 10's attribute byte (m = 2) and sprite 11's X (m = 3).
  ppu.setOamEntries(at(50, 8, [{ y: 200 }, { y: 200 }, { y: 200 }, { y: 200, x: 52 }]));
  eq(both(ppu), [53, null], 'and an X byte (52: lines 53-60)');
  // 8x16: a 9th sprite 8 lines lower overlaps only in tall sprites.
  ppu.setOamEntries(at(50, 8, [{ y: 58, tile: 0 }]));
  eq(both(ppu), [null, null], '8x8: no shared line');
  ppu.control.spriteHeight = 16;
  eq(both(ppu), [59, 59], '8x16: lines 59-66 have 9');
  ppu.control.spriteHeight = 8;
  // The line after the picture is evaluated too.
  ppu.setOamEntries(at(239, 9));
  eq(both(ppu), [240, 240], 'line 240 counts');
  ppu.setOamEntries(at(50, 9));
  ppu.mask.showBackground = false;
  eq(nesSpriteOverflow(ppu), 51, 'background off: still evaluated');
  ppu.mask.showSprites = false;
  eq(both(ppu), [null, null], 'rendering off: no evaluation');
  throws(() => nesSpriteOverflow(ppu, 'buggy'), /overflow model/);

  // A tall picture: unused sprites at Y 511 stay off every line.
  const tall = new VirtualPpu('vertical', { height: 360 });
  tall.setOamEntries(at(300, 8));
  eq(both(tall), [null, null], 'tall: 8 on a line');
  tall.setOamEntries(at(300, 9));
  eq(both(tall), [301, 301], 'tall: 9 on a line');

  // The renderers report the same line, with any spriteLimit.
  const system = Array.from({ length: 64 }, (_, i) => [i * 4, i * 2, 255 - i * 4]);
  const own = new NesConsole(system),
    staged = new NesConsole(system);
  useNesRender2d(staged);
  let seed = 7;
  const rnd = (n) => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 16) % n;
  let set = 0;
  for (let k = 0; k < 120; k++) {
    const bytes = Array.from({ length: 256 }, (_, i) => (i % 4 === 0 ? 40 + rnd(120) : rnd(256)));
    for (const c of [own, staged]) {
      c.ppu.setOamBytes(bytes);
      c.spriteLimit = k % 2 === 0;
      c.render();
    }
    eq(own.spriteOverflow, nesSpriteOverflow(own.ppu), 'console = nesSpriteOverflow');
    // Both call nesSpriteOverflow: this checks that drawNesTo sets the console's field.
    eq(staged.spriteOverflow, own.spriteOverflow, 'drawNesTo sets spriteOverflow');
    eq(own.renderer.spriteOverflow, own.spriteOverflow, 'renderer = console');
    if (own.spriteOverflow !== null) set++;
  }
  ok(set > 10 && set < 120, `some frames overflow, some do not (${set})`);
}

console.log(`PASS hardware features 0.14.0 (${checks} checks)`);
