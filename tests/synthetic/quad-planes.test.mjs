// PlaneUnit: scroll and rotation planes, windows, priorities, mixing and color offsets.
// Random setups are compared with a plain pixel-by-pixel version written here.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  PLANE_ONE,
  PlaneUnit,
  SpriteBuffer,
  perspectivePlane,
  planeChar,
  quadColor,
} from '@rosie-engine/quad';

let seed = 5;
const rand = (n) => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % n;
};
const W = 64,
  H = 48;
const wide = (v) => (v << 3) | (v >> 2);
const rgb = (c) => [wide(c & 31), wide((c >> 5) & 31), wide((c >> 10) & 31)];
const at = (pic, x, y, w = W) => [...pic.slice((y * w + x) * 4, (y * w + x) * 4 + 3)];
const make = () => {
  const unit = new PlaneUnit(W, H);
  for (let i = 0; i < 2048; i++) unit.colors[i] = (i * 2477 + 99) & 0x7fff;
  return unit;
};
const cells16 = {
  colors: 16,
  pixels: Uint8Array.from({ length: 64 * 64 }, () => (rand(3) ? rand(16) : 0)),
};
const cells256 = { colors: 256, pixels: Uint8Array.from({ length: 64 * 64 }, () => rand(256)) };
const randomMap = (size, width = 16, height = 8) => ({
  width,
  height,
  size,
  chars: Uint32Array.from({ length: width * height }, () =>
    planeChar(rand(60), { palette: rand(128), flipX: !rand(2), flipY: !rand(2) }),
  ),
});
// One solid color everywhere: color 1 of the palette.
const solid = (palette) => ({
  map: { width: 1, height: 1, size: 8, chars: Uint32Array.of(planeChar(0, { palette })) },
  cells: { colors: 16, pixels: new Uint8Array(64).fill(1) },
});
const solidColor = (unit, palette) => rgb(unit.colors[palette * 16 + 1]);
const mod = (v, n) => ((v % n) + n) % n;

// The color number in the color memory of map pixel (x, y), or -1: worked out the long way.
function lookup({ map, cells }, x, y) {
  x = mod(x, map.width * map.size);
  y = mod(y, map.height * map.size);
  const ch = map.chars[Math.floor(y / map.size) * map.width + Math.floor(x / map.size)];
  let px = x % map.size,
    py = y % map.size;
  if ((ch >>> 30) & 1) px = map.size - 1 - px;
  if (ch >>> 31) py = map.size - 1 - py;
  const cell = (ch & 0x7fff) + Math.floor(py / 8) * 2 + Math.floor(px / 8);
  const c = cells.pixels[cell * 64 + (py % 8) * 8 + (px % 8)];
  if (!c) return -1;
  const run = cells.colors === 16 ? (ch >>> 16) & 127 : ((ch >>> 16) & 127) >> 4;
  return run * cells.colors + c;
}

// Random scroll planes with windows, against lookup().
{
  for (let round = 0; round < 60; round++) {
    const unit = make();
    unit.back = rand(32768);
    const spans = Array.from({ length: H }, () => ({ left: rand(W), right: rand(W) }));
    const rect = { left: rand(40), right: 20 + rand(40), top: rand(20), bottom: 20 + rand(20) };
    unit.setWindow(0, rect);
    unit.setWindow(1, { lines: spans });
    const perRow = (n) => Array.from({ length: H }, () => rand(n) - (n >> 1));
    const planes = [0, 1, 2, 3].map((i) => ({
      map: randomMap(rand(2) ? 8 : 16),
      cells: rand(2) ? cells16 : cells256,
      priority: rand(8),
      scrollX: rand(1000) - 500,
      scrollY: rand(1000) - 500,
      ...(i < 2 && rand(2) ? { stepX: 64 + rand(900), stepY: 64 + rand(900) } : {}),
      ...(i < 2 && rand(2) ? { lineX: perRow(40), lineY: perRow(20) } : {}),
      ...(i < 2 && rand(2) ? { columnY: Array.from({ length: W / 8 }, () => rand(60)) } : {}),
      ...(rand(2)
        ? {
            window: {
              w0: [undefined, 'inside', 'outside'][rand(3)],
              w1: [undefined, 'inside', 'outside'][rand(3)],
              logic: ['or', 'and'][rand(2)],
            },
          }
        : {}),
    }));
    planes.forEach((p, i) => unit.setScroll(i, p));
    const pic = unit.render();
    const hidden = ({ window: u }, x, y) => {
      if (!u) return false;
      const in0 = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom,
        in1 = x >= spans[y].left && x <= spans[y].right;
      const says = [];
      if (u.w0) says.push(in0 === (u.w0 === 'inside'));
      if (u.w1) says.push(in1 === (u.w1 === 'inside'));
      if (!says.length) return false;
      return u.logic === 'and' ? says.every(Boolean) : says.some(Boolean);
    };
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let best = 0,
          color = unit.back;
        for (const p of planes) {
          if (p.priority <= best || hidden(p, x, y)) continue;
          const mx = p.scrollX + (p.lineX?.[y] ?? 0) + Math.floor((x * (p.stepX ?? 256)) / 256);
          const my =
            p.scrollY +
            (p.lineY?.[y] ?? 0) +
            (p.columnY?.[x >> 3] ?? 0) +
            Math.floor((y * (p.stepY ?? 256)) / 256);
          const n = lookup(p, mx, my);
          if (n < 0) continue;
          best = p.priority;
          color = unit.colors[n];
        }
        assert.deepEqual(at(pic, x, y), rgb(color), `round ${round} at ${x},${y}`);
      }
  }
}

// An unturned rotation plane is a scroll plane; moved, turned and scaled ones land right.
{
  const unit = make(),
    map = randomMap(8, 8, 8),
    plane = { map, cells: cells256, priority: 3 };
  unit.setScroll(0, { ...plane, scrollX: 13, scrollY: -7 });
  const scrolled = unit.render();
  unit.setScroll(0, null);
  unit.setRotation(0, { ...plane, move: [13 * PLANE_ONE, -7 * PLANE_ONE] });
  assert.deepEqual(unit.render(), scrolled);
  // A quarter turn about the map's (32, 16), seen from there.
  const c = [32 * PLANE_ONE, 16 * PLANE_ONE, 0];
  const quarter = { matrix: [0, -PLANE_ONE, 0, PLANE_ONE, 0, 0], view: c, center: c };
  unit.setRotation(0, { ...plane, ...quarter });
  const turned = unit.render();
  const color = (x, y) => {
    const n = lookup(plane, x, y);
    return rgb(n < 0 ? 0 : unit.colors[n]);
  };
  for (const [x, y] of [
    [32, 16],
    [40, 16],
    [32, 20],
    [3, 41],
  ])
    assert.deepEqual(at(turned, x, y), color(32 - (y - 16), 16 + (x - 32)), `turned ${x},${y}`);
  unit.setRotation(0, { ...plane, scaleX: 2 * 65536, scaleY: 32768 });
  const scaled = unit.render();
  assert.deepEqual(at(scaled, 10, 10), color(20, 5));
  // Past the edges of the 64 x 64 map.
  unit.setRotation(0, { ...plane, outside: 'clear', move: [-8 * PLANE_ONE, 30 * PLANE_ONE] });
  unit.back = quadColor(0, 255, 0);
  const cleared = unit.render();
  assert.deepEqual(at(cleared, 7, 0), [0, 255, 0]);
  assert.deepEqual(at(cleared, 20, 34), [0, 255, 0]);
  assert.deepEqual(at(cleared, 20, 33), lookup(plane, 12, 63) < 0 ? [0, 255, 0] : color(12, 63));
}

// A perspective floor: nothing down to the horizon, the camera's column below it, and the
// heading turns it.
{
  const unit = make();
  const map = randomMap(8, 64, 64),
    floor = {
      map,
      cells: { colors: 256, pixels: cells256.pixels.map((c) => c || 1) },
      priority: 1,
    };
  const cam = { x: 100 * PLANE_ONE, y: 300 * PLANE_ONE, height: 32, focal: 64, horizon: 15 };
  unit.back = quadColor(255, 0, 0);
  const look = (angle) => {
    unit.setRotation(0, { ...floor, ...perspectivePlane({ ...cam, angle }, W, H) });
    return unit.render();
  };
  const color = (x, y) => rgb(unit.colors[lookup(floor, x, y)]);
  const north = look(0);
  assert.deepEqual(at(north, 5, 15), [255, 0, 0], 'the sky');
  // Row 47 is 32 below the horizon: full size, 64 pixels ahead; row 31 is half that.
  assert.deepEqual(at(north, 32, 47), color(100, 236));
  assert.deepEqual(at(north, 42, 47), color(110, 236));
  assert.deepEqual(at(north, 42, 31), color(120, 172));
  assert.deepEqual(at(look(1024), 42, 47), color(164, 310), 'looking right, right is down');
  assert.throws(() => perspectivePlane({ ...cam, angle: 0, height: 0 }, W, H), /height 0/);
}

// Equal priorities: sprites, rotation 0 and 1, then scroll 0 to 3. Priority 0 is not shown.
{
  const unit = make(),
    sprites = new SpriteBuffer(W, H);
  sprites.pixels.fill(quadColor(255, 255, 0));
  for (let i = 0; i < 4; i++) unit.setScroll(i, { ...solid(i + 1), priority: 3 });
  unit.setRotation(0, { ...solid(9), priority: 3 });
  unit.setSprites({ priority: 3 });
  assert.deepEqual(at(unit.render(sprites), 0, 0), [255, 255, 0]);
  sprites.clear();
  assert.deepEqual(at(unit.render(sprites), 0, 0), solidColor(unit, 9), 'empty sprite pixels');
  unit.setRotation(1, { ...solid(8), priority: 3 });
  assert.throws(() => unit.render(), /no room for scroll planes/);
  unit.setRotation(1, null);
  unit.setRotation(0, null);
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(at(unit.render(), 0, 0), solidColor(unit, i + 1));
    unit.setScroll(i, { ...solid(i + 1), priority: 0 });
  }
  assert.deepEqual(at(unit.render(), 0, 0), [0, 0, 0]);
  unit.setRotation(1, { ...solid(8), priority: 3 });
  for (let i = 0; i < 4; i++) unit.setScroll(i, null);
  unit.setRotation(0, { ...solid(9), priority: 3 });
  assert.deepEqual(at(unit.render(), 0, 0), solidColor(unit, 9));
  unit.setRotation(0, { ...solid(9), priority: 2 });
  assert.deepEqual(at(unit.render(), 0, 0), solidColor(unit, 8));
}

// Mixing, line color, adding, offsets and where mixing is kept off.
{
  const unit = make();
  unit.colors[17] = quadColor(255, 0, 128) & 0x7fff;
  unit.colors[33] = quadColor(0, 255, 128) & 0x7fff;
  const red = [255, 0, 132],
    green = [0, 255, 132];
  const front = (o) => unit.setScroll(0, { ...solid(1), priority: 5, ...o });
  unit.setScroll(1, { ...solid(2), priority: 4 });
  unit.setScroll(2, { ...solid(3), priority: 3 });
  const shown = () => at(unit.render(), 0, 0);
  front({});
  assert.deepEqual(shown(), red);
  front({ mix: 15 });
  assert.deepEqual(shown(), [127, 127, 132], 'half and half');
  front({ mix: 31 });
  assert.deepEqual(shown(), green, 'only what is behind');
  front({ mix: 0 });
  assert.deepEqual(shown(), [247, 7, 132], '31 to 1');
  unit.add = true;
  assert.deepEqual(shown(), [255, 255, 255], 'added, stopping at 255');
  unit.add = false;
  unit.lineColor = Array.from({ length: H }, (_, y) => (y === 1 ? 31 : 0));
  front({ mix: 15, lineColor: true });
  const pic = unit.render();
  assert.deepEqual([at(pic, 0, 0)[0], at(pic, 0, 1)[0]], [127, 255]);
  front({ mix: 15, mixWindow: { w0: 'inside' } });
  unit.setWindow(0, { left: 4, right: 7 });
  const kept = unit.render();
  assert.deepEqual(
    [3, 4, 7, 8].map((x) => at(kept, x, 0)[0]),
    [127, 255, 255, 127],
  );
  unit.setOffset('a', [-255, 10, -32]);
  front({ offset: 'a' });
  assert.deepEqual(shown(), [0, 10, 100]);
  // The back color is mixed with when nothing else is behind, and fades with an offset.
  unit.setScroll(1, null);
  unit.setScroll(2, null);
  unit.back = quadColor(255, 255, 255) & 0x7fff;
  front({ mix: 31 });
  assert.deepEqual(shown(), [255, 255, 255]);
  unit.setScroll(0, null);
  unit.setOffset('b', [-256, -100, 0]);
  unit.backOffset = 'b';
  assert.deepEqual(shown(), [0, 155, 255]);
  unit.backOffset = null;
  unit.back = Array.from({ length: H }, (_, y) => y & 31);
  assert.deepEqual(at(unit.render(), 0, 7)[0], wide(7), 'a back color for each row');
}

// 2048-color cells use the whole color memory.
{
  const unit = make();
  const { map } = solid(0);
  const cells = { colors: 2048, pixels: new Uint16Array(64).fill(1999) };
  unit.setScroll(0, { map, cells, priority: 1 });
  assert.deepEqual(at(unit.render(), 0, 0), rgb(unit.colors[1999]));
  assert.throws(() => unit.setScroll(2, { map, cells, priority: 1 }), /256 colors at most/);
}

// Bad input.
{
  const unit = make(),
    ok = { ...solid(1), priority: 1 };
  const scroll = (i, o) => () => unit.setScroll(i, { ...ok, ...o });
  assert.throws(() => new PlaneUnit(4, 4), /width 4/);
  assert.throws(() => planeChar(-1), /cell -1/);
  assert.throws(() => planeChar(0, { palette: 128 }), /palette 128/);
  assert.throws(scroll(4, {}), /number 4/);
  assert.throws(scroll(0, { priority: 8 }), /priority 8/);
  assert.throws(scroll(0, { mix: 32 }), /mix 32/);
  assert.throws(scroll(0, { offset: 'c' }), /offset c/);
  assert.throws(scroll(0, { lineColor: true }), /needs a mix/);
  assert.throws(scroll(0, { stepX: 1025 }), /stepX 1025/);
  assert.throws(scroll(0, { lineX: [1, 2] }), /lineX: 2 of 48/);
  assert.throws(scroll(2, { stepX: 256 }), /has no stepX/);
  assert.throws(scroll(0, { map: { ...ok.map, width: 3 } }), /powers of two/);
  assert.throws(scroll(0, { map: { ...ok.map, width: 2 } }), /with 1 characters/);
  assert.throws(scroll(0, { map: { ...ok.map, size: 9 } }), /size 9/);
  assert.throws(scroll(0, { cells: { colors: 5, pixels: new Uint8Array(64) } }), /5 colors/);
  assert.throws(scroll(0, { window: { w0: 'in' } }), /use in/);
  assert.throws(scroll(0, { window: { w0: 'inside', logic: 'xor' } }), /logic xor/);
  const rotate = (o) => () => unit.setRotation(0, { ...ok, ...o });
  assert.throws(rotate({ matrix: [0.5, 0, 0, 0, 1, 0] }), /matrix 0.5/);
  assert.throws(rotate({ lineScale: [1] }), /lineScale: 1 of 48/);
  assert.throws(rotate({ outside: 'wrap' }), /outside wrap/);
  assert.throws(() => unit.setWindow(0, { left: 0.5, right: 1 }), /window 0.5/);
  assert.throws(() => unit.setWindow(0, { lines: [] }), /0 rows of 48/);
  assert.throws(() => unit.setOffset('a', [0, 0, 256]), /offset 256/);
  assert.throws(() => unit.setOffset('a', [0, 0]), /2 channels/);
  assert.throws(() => unit.render(new SpriteBuffer(8, 8)), /sprites of 8x8/);
  assert.throws(() => unit.render(null, new Uint8ClampedArray(4)), /RGBA size 4/);
  unit.back = [1];
  assert.throws(() => unit.render(), /back: 1 of 48/);
}

// Everything at once draws the same pixels on every engine.
{
  seed = 77;
  const unit = new PlaneUnit(320, 224),
    sprites = new SpriteBuffer(320, 224);
  for (let i = 0; i < 2048; i++) unit.colors[i] = rand(32768);
  for (let i = 0; i < 4000; i++) sprites.pixels[rand(320 * 224)] = 0x8000 | rand(32768);
  const view = { x: 5000, y: 90000, angle: 700, height: 40, horizon: 90 };
  unit.setRotation(0, {
    map: randomMap(16, 32, 32),
    cells: cells256,
    priority: 1,
    ...perspectivePlane(view, 320, 224),
  });
  unit.setScroll(0, {
    map: randomMap(8, 64, 32),
    cells: cells16,
    priority: 2,
    mix: 12,
    lineX: Array.from({ length: 224 }, (_, y) => (y * y) >> 6),
  });
  unit.setScroll(1, { map: randomMap(16), cells: cells16, priority: 5, stepX: 300, offset: 'a' });
  unit.setScroll(2, { map: randomMap(8), cells: cells16, priority: 6, window: { w0: 'outside' } });
  unit.setWindow(0, { left: 40, right: 200, top: 30, bottom: 120 });
  unit.setOffset('a', [20, -30, 0]);
  unit.setSprites({ priority: 4, mix: 8 });
  const hash = createHash('sha256').update(unit.render(sprites)).digest('hex').slice(0, 16);
  assert.equal(hash, 'e3da4ed500ab203d', 'scene hash');
}
console.log('PASS quad planes: scroll, rotation, windows, priority, mixing, offsets');
