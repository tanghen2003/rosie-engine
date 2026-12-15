// quad(): whole textures drawn forward over four corners. Unscaled copies, flips, no
// holes and no stray pixels, half-transparency, mesh, gouraud, clipping, and a scene's hash.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { SpriteBuffer, quad, quadColor } from '@rosie-engine/quad';

const P = (x, y) => ({ x, y });
const box = (x, y, w, h) => [P(x, y), P(x + w - 1, y), P(x + w - 1, y + h - 1), P(x, y + h - 1)];
let seed = 7;
const rand = (n) => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % n;
};
const solid = (w, h, c) => ({ w, h, texels: new Uint16Array(w * h).fill(c) });
const count = (fb) => fb.pixels.reduce((n, c) => n + (c ? 1 : 0), 0);
const channels = (c) => [c & 31, (c >> 5) & 31, (c >> 10) & 31];

const RED = quadColor(255, 0, 0),
  GRAY = quadColor(128, 128, 128);
const art = {
  w: 16,
  h: 8,
  texels: Uint16Array.from({ length: 128 }, (_, i) => (i % 7 ? 0x8000 | (i * 251) : 0)),
};

// Unscaled, the picture is the texture, and flipped corners flip it.
{
  const fb = new SpriteBuffer(24, 12);
  quad(fb, art, box(3, 2, 16, 8));
  const at = (x, y) => fb.pixels[y * 24 + x];
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 16; x++) assert.equal(at(x + 3, y + 2), art.texels[y * 16 + x]);
  assert.equal(count(fb), art.texels.filter((c) => c).length, 'nothing outside it');
  const [a, b, c, d] = box(3, 2, 16, 8);
  fb.clear();
  quad(fb, art, [b, a, d, c]);
  for (let x = 0; x < 16; x++) assert.equal(at(18 - x, 2), art.texels[x]);
  fb.clear();
  quad(fb, art, box(0, 0, 8, 4));
  assert.equal(fb.pixels[1], art.texels[2], 'half size shows every other texel');
}

// Random convex quads: every pixel at least one inside the sides is drawn, and none more than
// 2.25 outside (rounding the line's ends and its steps, 1.21 at most, and the extra pixel).
{
  const fb = new SpriteBuffer(96, 96),
    tex = solid(8, 8, RED);
  let tested = 0;
  while (tested < 300) {
    const q = Array.from({ length: 4 }, () => P(rand(90) + 3, rand(90) + 3));
    const turns = q.map((a, i) => {
      const b = q[(i + 1) % 4],
        c = q[(i + 2) % 4];
      return Math.sign((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x));
    });
    if (Math.abs(turns.reduce((s, t) => s + t)) !== 4) continue;
    tested++;
    fb.clear();
    quad(fb, tex, q);
    for (let y = 0; y < 96; y++)
      for (let x = 0; x < 96; x++) {
        // The smallest signed distance from the sides: positive inside.
        let inside = Infinity;
        for (let i = 0; i < 4; i++) {
          const a = q[i],
            b = q[(i + 1) % 4];
          const cross = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
          inside = Math.min(inside, (cross * turns[0]) / Math.hypot(b.x - a.x, b.y - a.y));
        }
        const drawn = fb.pixels[y * 96 + x] !== 0;
        if (inside >= 1) assert.ok(drawn, `hole at ${x},${y} in ${JSON.stringify(q)}`);
        if (inside < -2.25) assert.ok(!drawn, `stray ${x},${y} in ${JSON.stringify(q)}`);
      }
  }
}

// Corners in one place: a triangle, a line, a single pixel.
{
  const fb = new SpriteBuffer(32, 32),
    tex = solid(8, 8, RED);
  quad(fb, tex, [P(4, 4), P(4, 4), P(20, 20), P(4, 20)]);
  assert.ok(fb.pixels[18 * 32 + 6] && !fb.pixels[6 * 32 + 18], 'a triangle');
  fb.clear();
  quad(fb, tex, [P(2, 5), P(9, 5), P(9, 5), P(2, 5)]);
  assert.equal(count(fb), 8, 'a line');
  fb.clear();
  quad(fb, tex, [P(5, 5), P(5, 5), P(5, 5), P(5, 5)]);
  assert.equal(count(fb), 1, 'a pixel');
}

// Half-transparency: replaces empty pixels, averages drawn ones; an upright quad mixes each
// pixel once, a turned one some of them twice.
{
  const fb = new SpriteBuffer(48, 48),
    tex = solid(8, 8, quadColor(248, 0, 0));
  const blend = { calc: 'blend' };
  quad(fb, tex, box(0, 0, 8, 8), blend);
  assert.equal(fb.pixels[0], tex.texels[0], 'replaces where nothing was drawn');
  quad(fb, solid(48, 48, quadColor(0, 0, 248)), box(0, 0, 48, 48));
  quad(fb, tex, box(0, 0, 8, 8), blend);
  assert.deepEqual(channels(fb.pixels[0]), [15, 0, 15]);
  assert.ok(fb.pixels.slice(0, 8).every((c) => c === fb.pixels[0]));
  quad(fb, tex, [P(16, 8), P(40, 14), P(34, 38), P(10, 32)], blend);
  const reds = new Set();
  for (let y = 18; y < 30; y++)
    for (let x = 18; x < 30; x++) reds.add(channels(fb.pixels[y * 48 + x])[0]);
  assert.deepEqual(
    [...reds].sort((a, b) => a - b),
    [15, 22],
    'mixed once and twice',
  );
}

// Mesh: only pixels whose x + y is even, wherever the quad is.
{
  const fb = new SpriteBuffer(32, 32);
  quad(fb, solid(8, 8, RED), box(5, 4, 8, 8), { mesh: true });
  for (let i = 0; i < 1024; i++) {
    const x = i % 32,
      y = i >> 5,
      inside = x >= 5 && x < 13 && y >= 4 && y < 12;
    assert.equal(fb.pixels[i] !== 0, inside && (x + y) % 2 === 0);
  }
}

// Gouraud adds shade - 16 to each channel and stops at 0 and 31.
{
  const fb = new SpriteBuffer(32, 32),
    tex = solid(8, 8, GRAY);
  const flat = (r, g, b) => ({ gouraud: Array.from({ length: 4 }, () => [r, g, b]) });
  const shadeOf = (o) => (quad(fb, tex, box(0, 0, 8, 8), o), channels(fb.pixels[33]));
  assert.deepEqual(channels(GRAY), [16, 16, 16]);
  assert.deepEqual(shadeOf(flat(16, 16, 16)), [16, 16, 16]);
  assert.deepEqual(shadeOf(flat(0, 16, 31)), [0, 16, 31]);
  assert.deepEqual(shadeOf(flat(20, 10, 16)), [20, 10, 16]);
  quad(fb, solid(8, 8, RED), box(0, 0, 8, 8), flat(31, 0, 16));
  assert.deepEqual(channels(fb.pixels[0]), [31, 0, 0], 'stops at 31 and 0');
  const ramp = {
    gouraud: [
      [0, 16, 16],
      [31, 16, 16],
      [31, 16, 16],
      [0, 16, 16],
    ],
  };
  quad(fb, tex, box(0, 0, 32, 32), ramp);
  const row = Array.from({ length: 32 }, (_, x) => channels(fb.pixels[5 * 32 + x])[0]);
  assert.deepEqual([row[0], row[31]], [0, 31]);
  assert.ok(
    row.every((v, x) => x === 0 || v >= row[x - 1]),
    'rises from A to B',
  );
}

// The quick paths and the general one draw the same pixels: a clip rectangle that cuts
// nothing from what is compared forces the general one.
{
  const shade = () => [rand(32), rand(32), rand(32)];
  for (let i = 0; i < 400; i++) {
    const q = Array.from({ length: 4 }, () => P(rand(80) - 8, rand(80) - 8));
    const o = [{}, { calc: 'blend' }, { gouraud: [shade(), shade(), shade(), shade()] }][i % 3];
    const whole = new SpriteBuffer(96, 96),
      cut = new SpriteBuffer(96, 96);
    for (const fb of [whole, cut]) quad(fb, solid(96, 96, GRAY), box(0, 0, 96, 96));
    cut.setClip(20, 20, 30, 30);
    // Moved inside the large buffer, so the uncut one takes a quick path.
    const moved = q.map(({ x, y }) => P(x + 8, y + 8));
    quad(whole, art, moved, o);
    quad(cut, art, moved, o);
    for (let y = 0; y < 96; y++)
      for (let x = 0; x < 96; x++) {
        const within = x >= 20 && x < 50 && y >= 20 && y < 50;
        assert.equal(cut.pixels[y * 96 + x], within ? whole.pixels[y * 96 + x] : GRAY);
      }
  }
}

// Bad input.
{
  const fb = new SpriteBuffer(8, 8),
    tex = solid(8, 8, RED);
  assert.throws(() => new SpriteBuffer(0, 8), RangeError);
  assert.throws(() => fb.setClip(0.5, 0, 1, 1), RangeError);
  assert.throws(() => fb.toRgba(new Uint8ClampedArray(3)), RangeError);
  assert.throws(() => quad(fb, tex, [P(0, 0)]), /1 corners/);
  assert.throws(() => quad(fb, tex, [P(0.5, 0), P(1, 0), P(1, 1), P(0, 1)]), /corner 0.5,0/);
  assert.throws(() => quad(fb, { w: 8, h: 9, texels: tex.texels }, box(0, 0, 8, 8)), /64 texels/);
  const bad = { gouraud: Array.from({ length: 4 }, () => [32, 0, 0]) };
  assert.throws(() => quad(fb, tex, box(0, 0, 8, 8), bad), /shade 32/);
  fb.setClip(2, 2, 3, 3);
  fb.resetClip();
  quad(fb, tex, box(20, 20, 8, 8));
  assert.equal(count(fb), 0, 'off the picture');
  quad(fb, tex, box(0, 0, 1, 1));
  assert.deepEqual([...fb.toRgba().slice(0, 8)], [255, 0, 0, 255, 0, 0, 0, 0]);
}

// A scene with everything in it draws the same pixels on every engine.
{
  const fb = new SpriteBuffer(320, 224);
  const shade = () => [rand(32), rand(32), rand(32)];
  seed = 99;
  for (let i = 0; i < 300; i++) {
    const x = rand(340) - 10,
      y = rand(240) - 10;
    const q = box(x, y, 24, 24).map((p) => P(p.x + rand(17) - 8, p.y + rand(17) - 8));
    quad(fb, art, q, {
      calc: i % 3 ? 'replace' : 'blend',
      mesh: i % 5 === 0,
      ...(i % 2 ? { gouraud: [shade(), shade(), shade(), shade()] } : {}),
    });
  }
  const hash = createHash('sha256').update(fb.toRgba()).digest('hex').slice(0, 16);
  assert.equal(hash, '0faaed1f9ba35b9f', 'scene hash');
}
console.log('PASS quad: forward textures, blend, mesh, gouraud, clip');
