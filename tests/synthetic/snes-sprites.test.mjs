// Synthetic tests for the SNES sprite limits as the hardware has them (fidelity P2): the
// range over / time over flags per line, the priority rotation (obj.firstSprite), the
// hardware's sliver drop order, their snapshots, the render2d translation and the sprite
// load debug view. Tiles and colors are made up: sprite i shows a color of its own.
import assert from 'node:assert/strict';
import {
  SnesConsole,
  LAYER,
  encodeTile,
  snesSpriteLoad,
  drawSnesSpriteLoad,
} from '@rosie-engine/snes';
import { drawSnesTo, snesStageDraw } from '@rosie-engine/snes/render2d';
import { Stage } from '@rosie-engine/render2d';

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};
const ok = (c, msg) => {
  assert.ok(c, msg);
  checks++;
};
const throws = (fn, re, msg) => {
  assert.throws(fn, re, msg);
  checks++;
};

const W = 256,
  H = 224;
const colors = new Uint16Array(W * H);
// Sprite i uses tile 2 * (i % 15) (solid color 1 + i % 15) and palette i / 15: 8 palettes x 15
// colors give 120 different sprites.
const colorOf = (i) => 1 + (i % 15);
const paletteOf = (i) => Math.floor(i / 15) % 8;
// The CGRAM value sprite i shows.
const shade = (i) => 128 + paletteOf(i) * 16 + colorOf(i);
function setup(size = 0) {
  const c = new SnesConsole();
  const p = c.ppu;
  p.mainScreen = LAYER.OBJ;
  p.obj.size = size;
  // Tile 2k (and 2k+1, 2k+16, 2k+17 for 16x16 sprites) is solid color k + 1.
  for (let k = 0; k < 15; k++) {
    const tile = encodeTile(new Array(64).fill(k + 1), 4);
    for (const d of [0, 1, 16, 17]) p.writeVram((2 * k + d) * 16, tile);
  }
  // CGRAM entry n holds n itself, so a pixel's color says which entry won.
  for (let n = 1; n < 256; n++) p.cgram[n] = n;
  p.cgram[0] = 0;
  p.revisions.cgram++;
  return c;
}
// Sprites for setSprites: sprite i at (x(i), y) showing its own color.
const sprites = (n, x, y, o = {}) =>
  Array.from({ length: n }, (_, i) => ({
    x: x(i),
    y,
    tile: 2 * (colorOf(i) - 1),
    palette: paletteOf(i),
    priority: 3,
    ...o,
  }));
function frame(c) {
  c.renderer.render(c.ppu, c.frame, {
    colors,
    spriteLimit: c.spriteLimit,
    spriteDropOrder: c.spriteDropOrder,
  });
  return (x, y) => colors[y * W + x];
}

// ---- range over: more than 32 sprites on a line ----
{
  const c = setup();
  c.ppu.setSprites(sprites(32, (i) => i * 8, 40));
  frame(c);
  eq(c.renderer.spriteFlags.rangeOver, false, '32 sprites are not over');
  eq(c.renderer.spriteFlags.lines[40], 0);
  c.ppu.setSprites(sprites(33, (i) => (i * 7) % 250, 40));
  const at = frame(c);
  const f = c.renderer.spriteFlags;
  eq([f.rangeOver, f.timeOver], [true, false], '33 sprites: range over only');
  eq([f.lines[39], f.lines[40], f.lines[47], f.lines[48]], [0, 1, 1, 0], 'lines 40-47');
  eq(c.renderer.droppedSprites, 8, 'sprite 32 dropped on each of its 8 lines');
  // Sprite 32 (the last evaluated, at x 224) is the one left out.
  eq([at(222, 40), at(228, 40)], [shade(31), 0], 'sprite 32 is not drawn');
  c.spriteLimit = false;
  frame(c);
  eq(c.renderer.droppedSprites, 0, 'no limit draws them all');
  eq(c.renderer.spriteFlags.rangeOver, true, 'the flags still say what the hardware does');
}

// ---- time over: more than 34 slivers, and which ones go ----
{
  // 18 sprites of 16x16, 8 pixels apart: 36 slivers on lines 60..75.
  const c = setup();
  c.ppu.setSprites(sprites(18, (i) => i * 8, 60, { large: false }));
  c.ppu.obj.size = 3; // 16x16 small
  let at = frame(c);
  let f = c.renderer.spriteFlags;
  eq([f.rangeOver, f.timeOver, f.lines[60], f.lines[75], f.lines[76]], [false, true, 2, 2, 0]);
  eq(c.renderer.droppedSprites, 16, 'one sprite short of slivers on each of 16 lines');
  // 'rosie': the front sprites keep theirs; the last sprite (17) loses both slivers.
  eq(at(3, 60), shade(0), 'rosie: sprite 0 drawn');
  eq(at(17 * 8 + 12, 60), 0, 'rosie: the right half of sprite 17 is gone');
  eq(at(17 * 8 + 4, 60), shade(16), 'rosie: sprite 16 still covers x 136-143');
  // 'hardware': slivers load from the back, so sprite 0 (the front) loses both.
  c.spriteDropOrder = 'hardware';
  at = frame(c);
  f = c.renderer.spriteFlags;
  eq(f.timeOver, true, 'the flag does not depend on the drop order');
  eq(c.renderer.droppedSprites, 16);
  eq(at(3, 60), 0, 'hardware: sprite 0 is gone');
  eq(at(9, 60), shade(1), 'hardware: sprite 1 shows where sprite 0 was in front');
  eq(at(17 * 8 + 12, 60), shade(17), 'hardware: sprite 17 is drawn');
  // With no sliver limit the order does not matter.
  c.spriteLimit = false;
  const free = frame(c);
  c.spriteDropOrder = 'rosie';
  const free2 = frame(c);
  eq(free(3, 60), free2(3, 60));
  eq(free(17 * 8 + 12, 60), shade(17));
  // A partly dropped sprite keeps its left slivers: 17 sprites of two slivers and one with
  // a single sliver on screen make 35, so sprite 0 keeps one.
  c.spriteLimit = true;
  c.spriteDropOrder = 'hardware';
  c.ppu.setSprites([
    ...sprites(17, (i) => i * 8, 60),
    { x: 250, y: 60, tile: 4, palette: 0, priority: 3 },
  ]);
  at = frame(c);
  eq(c.renderer.spriteFlags.lines[60], 2, '35 slivers');
  eq([at(3, 60), at(9, 60)], [shade(0), shade(1)], 'sprite 0 keeps its left sliver');
  eq(at(250, 60), 3 + 128, 'the back sprite keeps its one sliver');
}

// ---- the priority rotation ----
{
  const c = setup();
  c.ppu.setSprites(sprites(10, () => 100, 100));
  eq(frame(c)(104, 104), shade(0), 'sprite 0 in front by default');
  c.ppu.obj.firstSprite = 5;
  eq(frame(c)(104, 104), shade(5), 'firstSprite 5 is in front');
  c.ppu.setSprites(sprites(10, (i) => 100 + i, 100));
  const at = frame(c);
  eq([at(106, 100), at(104, 100)], [shade(5), shade(0)], 'sprites 0-4 come after 5-9');
  // Under the line limit the rotation decides who is left out.
  c.ppu.setSprites(sprites(33, (i) => (i * 7) % 250, 150));
  c.ppu.obj.firstSprite = 1;
  frame(c);
  eq(c.renderer.droppedSprites, 8);
  const load = snesSpriteLoad(c.ppu);
  eq([load.sprites[150], load.slivers[150], load.flags[150]], [33, 32, 1]);
  eq(frame(c)(0, 150), 0, 'sprite 0, evaluated last, is the one dropped');
  // Snapshots: absent by default, kept when set, cleared on restore.
  const plain = setup();
  ok(!('firstSprite' in plain.ppu.snapshot().obj), 'no firstSprite in a default snapshot');
  plain.ppu.obj.firstSprite = 0;
  ok(!('firstSprite' in plain.ppu.snapshot().obj), 'nor when it is 0');
  const s = c.snapshot();
  eq(s.ppu.obj.firstSprite, 1);
  plain.restore(s);
  eq(plain.ppu.obj.firstSprite, 1);
  plain.restore(setup().snapshot());
  ok(!('firstSprite' in plain.ppu.obj), 'restored away');
}

// ---- the console's drop order in snapshots ----
{
  const c = setup();
  ok(!('spriteDropOrder' in c.snapshot()), 'left out at the default');
  c.spriteDropOrder = 'hardware';
  const s = c.snapshot();
  eq(s.spriteDropOrder, 'hardware');
  const d = setup();
  d.restore(s);
  eq(d.spriteDropOrder, 'hardware');
  d.restore(setup().snapshot());
  eq(d.spriteDropOrder, 'rosie');
  throws(() => d.restore({ ...s, spriteDropOrder: 'random' }), /sprite drop order random/);
}

// ---- the render2d translation draws and flags the same ----
{
  const c = setup(3);
  c.ppu.setSprites([
    ...sprites(18, (i) => i * 8, 60),
    ...sprites(40, (i) => (i * 5) % 240, 120, { tile: 4 }),
  ]);
  c.ppu.obj.firstSprite = 3;
  for (const order of ['rosie', 'hardware']) {
    c.spriteDropOrder = order;
    const stage = new Stage(W, H);
    stage.begin();
    drawSnesTo(c, stage);
    const got = stage.render().slice();
    const want = c.render();
    eq(got, want, `${order}: same pixels`);
    eq(snesStageDraw(c).spriteFlags, c.renderer.spriteFlags, `${order}: same flags`);
    eq(snesStageDraw(c).droppedSprites, c.renderer.droppedSprites);
  }
  const f = c.renderer.spriteFlags;
  eq([f.lines[60], f.lines[120]], [2, 3], 'time over; range and time over');
  // Hiding the sprites keeps the flags (they describe the hardware), not the drops.
  c.renderOptions.hideLayers = LAYER.OBJ;
  c.render();
  eq(c.renderer.spriteFlags.lines[60], 2);
  eq(c.renderer.droppedSprites, 0);
}

// ---- which lines are evaluated: force blank, brightness 0, OBJ off; X = -256 ----
{
  const c = setup();
  c.ppu.setSprites(sprites(33, (i) => (i * 7) % 250, 40));
  const both = (msg) => {
    const stage = new Stage(W, H);
    stage.begin();
    drawSnesTo(c, stage);
    eq(stage.render().slice(), c.render(), `${msg}: same pixels`);
    eq(snesStageDraw(c).spriteFlags, c.renderer.spriteFlags, `${msg}: renderer and Stage agree`);
    eq(snesStageDraw(c).droppedSprites, c.renderer.droppedSprites, `${msg}: same drops`);
    return c.renderer.spriteFlags;
  };
  c.ppu.forceBlank = true;
  eq(both('force blank').rangeOver, false, 'force blank: no evaluation');
  c.ppu.forceBlank = false;
  c.ppu.brightness = 0;
  eq(both('brightness 0').lines[40], 1, 'brightness 0: evaluated (only shown black)');
  eq(c.renderer.droppedSprites, 0, 'nothing shown, nothing counted as dropped');
  c.ppu.brightness = 15;
  c.ppu.setHdma([{ line: 44, target: 'brightness', value: 0 }]);
  eq(both('brightness 0 from a line').lines[45], 1);
  eq(c.renderer.droppedSprites, 4, 'drops counted on the four bright lines');
  c.ppu.setHdma([]);
  c.ppu.mainScreen = 0;
  eq(both('OBJ off').lines[40], 1, 'OBJ off on both screens: still evaluated');
  c.ppu.mainScreen = LAYER.OBJ;
  // 32 sprites on the line plus one parked at X = -256: range over, as on hardware, and the
  // last visible one is dropped.
  c.ppu.setSprites([{ x: -256, y: 40, tile: 0 }, ...sprites(32, (i) => i * 7, 40)]);
  const f = both('X = -256');
  eq(f.lines[40], 1, 'a sprite at X = -256 counts toward the 32');
  const at = frame(c);
  eq(at(31 * 7 + 1, 40), 0, 'the 33rd sprite on the line is not drawn');
  c.ppu.setSprites([{ x: -255, y: 40, tile: 0 }, ...sprites(32, (i) => i * 7, 40)]);
  eq(both('X = -255').lines[40], 0, 'X = -255 (off the line) does not count');
}

// ---- the sprite load debug view ----
{
  const c = setup(3);
  c.ppu.setSprites(sprites(18, (i) => i * 8, 60));
  const load = snesSpriteLoad(c.ppu);
  eq([load.sprites[60], load.slivers[60], load.flags[60]], [18, 36, 2]);
  eq([load.sprites[59], load.slivers[59], load.flags[59]], [0, 0, 0]);
  const v = drawSnesSpriteLoad(c.ppu);
  eq([v.width, v.height], [160, 224]);
  const px = (x, y) =>
    Array.from(v.data.subarray((y * v.width + x) * 4, (y * v.width + x) * 4 + 4));
  eq(px(0, 60), [160, 160, 160, 255], 'sprite bar');
  eq(px(36, 60), [0, 0, 0, 255], 'past 18 sprites');
  eq(px(64, 60), [255, 255, 255, 255], 'the 32-sprite tick');
  eq(px(80 + 68, 60), [255, 255, 255, 255], 'the 34-sliver tick');
  eq(px(80 + 70, 60), [230, 40, 40, 255], 'slivers past the limit in red');
  eq(px(0, 59), [0, 0, 0, 255], 'an empty line');
  throws(() => drawSnesSpriteLoad(c.ppu, 0), /scale 0/);
}

console.log(`PASS snes sprite limits (${checks} checks)`);
