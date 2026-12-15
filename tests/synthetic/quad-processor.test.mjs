// The quad chip: textures with tables and banks, color calculations, its memory, commands,
// clipping, its two pictures, and sprites with their own priorities among planes.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  PlaneUnit,
  QUAD_VRAM_BYTES,
  QuadProcessor,
  QuadVram,
  SpriteBuffer,
  paletteCode,
  planeChar,
  quad,
  quadColor,
  quadLine,
} from '@rosie-engine/quad';

const P = (x, y) => ({ x, y });
const box = (x, y, w, h) => [P(x, y), P(x + w - 1, y), P(x + w - 1, y + h - 1), P(x, y + h - 1)];
const channels = (c) => [c & 31, (c >> 5) & 31, (c >> 10) & 31];
let seed = 11;
const rand = (n) => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % n;
};
const W = 64,
  H = 48;
const bytes = (n, max) => Uint8Array.from({ length: n }, () => rand(max));
const RED = quadColor(255, 0, 0),
  BLUE = quadColor(0, 0, 255);
const solid = (c) => ({ w: 8, h: 8, texels: new Uint16Array(64).fill(c) });
// A processor with a frame begun and the textures loaded.
const start = (...textures) => {
  const q = new QuadProcessor(W, H);
  for (const t of textures) q.vram.load(t);
  q.begin();
  return q;
};
const shown = (q) => (q.end(), q.shown);
const pixel = (fb, x, y) => fb.pixels[y * fb.width + x];

// Table and bank textures draw what the same words in a color texture draw.
{
  const table = Uint16Array.from({ length: 16 }, (_, i) =>
    i % 3 ? quadColor(i * 16, 255 - i * 16, 80) : paletteCode(i * 5, { priority: 2 }),
  );
  const art = { w: 16, h: 8, texels: bytes(128, 16) };
  const bank = paletteCode(0x340, { priority: 3, mix: 1 });
  const pairs = [
    [{ ...art, table }, (t) => table[t], {}],
    [{ ...art, colors: 16 }, (t) => bank | t, { bank }],
    [{ w: 16, h: 8, texels: bytes(128, 64), colors: 64 }, (t) => bank | t, { bank }],
  ];
  const turned = [P(10, 5), P(50, 9), P(44, 40), P(3, 33)];
  for (const [tex, word, o] of pairs) {
    const same = { w: 16, h: 8, texels: Uint16Array.from(tex.texels, (t) => (t ? word(t) : 0)) };
    const shade = {
      gouraud: [
        [31, 0, 16],
        [0, 31, 16],
        [16, 16, 16],
        [20, 20, 0],
      ],
    };
    for (const extra of [{}, { calc: 'blend' }, { mesh: true }, shade]) {
      const a = new SpriteBuffer(W, H),
        b = new SpriteBuffer(W, H);
      for (const fb of [a, b]) fb.pixels.fill(BLUE);
      quad(a, tex, turned, { ...o, ...extra });
      quad(b, same, turned, extra);
      assert.deepEqual(a.pixels, b.pixels);
    }
  }
  assert.equal(paletteCode(5, { priority: 3, mix: 2 }), (3 << 13) | (2 << 11) | 5);
  // A table changed between two drawings changes the second.
  const fb = new SpriteBuffer(W, H),
    one = { w: 8, h: 1, texels: new Uint8Array(8).fill(1), table: new Uint16Array(16) };
  for (const [y, c] of [
    [0, RED],
    [1, BLUE],
  ]) {
    one.table[1] = c;
    quad(fb, one, box(0, y, 8, 1));
  }
  assert.deepEqual([pixel(fb, 0, 0), pixel(fb, 0, 1)], [RED, BLUE]);
  // Wider than the row of words made at first.
  const long = { w: 600, h: 1, texels: new Uint8Array(600).fill(7), colors: 16 };
  quad(fb, long, box(0, 2, 64, 1), { bank: 32 });
  assert.equal(pixel(fb, 63, 2), 39);
}

// Every color calculation, over a color, a palette code and an empty pixel.
{
  const code = paletteCode(77),
    gray = quadColor(128, 64, 248);
  const flat = (v) => [0, 1, 2, 3].map(() => [v, v, v]);
  const cases = [
    // options, over red, over a code, over nothing
    [{}, [16, 8, 31], [16, 8, 31], [16, 8, 31]],
    [{ calc: 'half' }, [8, 4, 15], [8, 4, 15], [8, 4, 15]],
    [{ calc: 'blend' }, [23, 4, 15], [16, 8, 31], [16, 8, 31]],
    [{ calc: 'shadow' }, [15, 0, 0], code, 0],
    [{ gouraud: flat(20) }, [20, 12, 31], [20, 12, 31], [20, 12, 31]],
    [{ gouraud: flat(20), calc: 'half' }, [10, 6, 15], [10, 6, 15], [10, 6, 15]],
    [{ gouraud: flat(20), calc: 'blend' }, [25, 6, 15], [20, 12, 31], [20, 12, 31]],
  ];
  for (const [o, ...want] of cases)
    [RED, code, 0].forEach((below, i) => {
      const q = start(solid(gray));
      q.begin(below);
      q.polygon(gray, box(0, 0, 8, 8), o);
      const c = pixel(shown(q), 3, 3);
      if (typeof want[i] === 'number') assert.equal(c, want[i], JSON.stringify(o));
      else {
        assert.ok(c & 0x8000);
        assert.deepEqual(channels(c), want[i], `${JSON.stringify(o)} over ${i}`);
      }
    });
  // A palette code is copied whatever is asked.
  for (const [o] of cases.filter(([c]) => c.calc !== 'shadow')) {
    const q = start();
    q.begin(RED);
    q.polygon(code, box(0, 0, 8, 8), o);
    assert.equal(pixel(shown(q), 3, 3), code);
  }
}

// Sprites: full size, flipped, stretched, mirrored; the origin moves them.
{
  const tex = { w: 8, h: 2, texels: bytes(16, 15).map((t) => t + 1), colors: 16 };
  const row = (fb, y, x0 = 0, n = 8) => [...fb.pixels.slice(y * W + x0, y * W + x0 + n)];
  const top = [...tex.texels.slice(0, 8)],
    bottom = [...tex.texels.slice(8)];
  const q = start(tex);
  q.sprite(tex, 0, 0);
  q.sprite(tex, 0, 4, { flipX: true });
  q.sprite(tex, 0, 8, { flipY: true });
  q.setOrigin(20, 10);
  q.sprite(tex, -2, 3);
  q.scaled(tex, P(0, 20), P(15, 21));
  q.scaled(tex, P(7, 24), P(0, 25));
  const fb = shown(q);
  assert.deepEqual([row(fb, 0), row(fb, 1)], [top, bottom]);
  assert.deepEqual(row(fb, 4), [...top].reverse());
  assert.deepEqual([row(fb, 8), row(fb, 9)], [bottom, top]);
  assert.deepEqual(row(fb, 13, 18), top);
  assert.deepEqual(
    row(fb, 30, 20, 16),
    top.flatMap((t) => [t, t]),
  );
  assert.deepEqual(row(fb, 34, 20), [...top].reverse());
  assert.equal(q.commands, 6);
}

// Lines: both ends, one pixel a step, shaded from end to end; an outline's corners are
// drawn twice.
{
  const fb = new SpriteBuffer(W, H);
  quadLine(fb, RED, P(2, 3), P(12, 7));
  const drawn = [...fb.pixels].flatMap((c, i) => (c ? [P(i % W, Math.floor(i / W))] : []));
  assert.equal(drawn.length, 11);
  assert.ok(pixel(fb, 2, 3) && pixel(fb, 12, 7));
  const gouraud = [
    [0, 16, 16],
    [31, 16, 16],
  ];
  quadLine(fb, quadColor(128, 0, 0), P(0, 20), P(31, 20), { gouraud });
  assert.deepEqual(
    [0, 31].map((x) => channels(pixel(fb, x, 20))[0]),
    [0, 31],
  );
  const q = start();
  q.begin(quadColor(0, 0, 248));
  const shade = [0, 1, 2, 3].map(() => [16, 16, 16]);
  for (const [x, o] of [
    [4, {}],
    [24, { gouraud: shade }],
  ])
    q.outline(quadColor(248, 0, 0), box(x, 4, 10, 10), { calc: 'blend', ...o });
  const out = shown(q);
  for (const x of [4, 24]) {
    assert.deepEqual(channels(pixel(out, x + 5, 4)), [15, 0, 15]);
    assert.deepEqual(channels(pixel(out, x, 4)), [22, 0, 7], 'a corner');
    assert.equal(pixel(out, x + 5, 8), quadColor(0, 0, 248), 'nothing inside');
  }
}

// Clipping: inside, outside, and not asked for; the origin does not move the rectangle.
{
  for (const clip of [undefined, 'inside', 'outside']) {
    const q = start();
    q.setClip(10, 10, 20, 15);
    q.setOrigin(5, 5);
    q.polygon(RED, box(-5, -5, 40, 40), clip ? { clip } : {});
    const fb = shown(q);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const within = x >= 10 && x < 30 && y >= 10 && y < 25,
          covered = x < 40 && y < 40;
        const want = covered && (!clip || within === (clip === 'inside'));
        assert.equal(pixel(fb, x, y) !== 0, want, `${clip} at ${x},${y}`);
      }
  }
}

// Two pictures: what is being drawn is not seen until end().
{
  const q = new QuadProcessor(W, H);
  q.begin();
  q.polygon(RED, box(0, 0, 8, 8));
  assert.equal(pixel(q.shown, 0, 0), 0);
  q.end();
  assert.equal(pixel(q.shown, 0, 0), RED);
  q.begin(paletteCode(3));
  assert.equal(pixel(q.shown, 0, 0), RED);
  q.end();
  assert.equal(pixel(q.shown, 0, 0), 3);
  assert.throws(() => q.end(), /without begin/);
  assert.throws(() => q.polygon(RED, box(0, 0, 8, 8)), /outside begin/);
}

// Memory: sizes by depth, sharing, what does not fit, and the rules for textures.
{
  const vram = new QuadVram();
  const tex = (colors, w = 16, h = 10) => ({ w, h, texels: new Uint8Array(w * h), colors });
  assert.equal(vram.load(tex(16)), 0);
  assert.equal(vram.used, 96, '80 bytes, rounded up to 32s');
  const big = tex(256);
  assert.equal(vram.load(big), 96);
  assert.equal(vram.load(big), 96, 'loaded once');
  assert.equal(vram.used, 256);
  vram.load({ w: 8, h: 2, texels: new Uint16Array(16) });
  assert.equal(vram.used, 288);
  const table = new Uint16Array(16);
  const a = { w: 8, h: 8, texels: new Uint8Array(64), table },
    b = { w: 8, h: 8, texels: new Uint8Array(64), table };
  vram.load(a);
  vram.load(b);
  assert.equal(vram.used, 288 + 32 * 3, 'a table shared');
  const other = { ...a, table: new Uint16Array(16) };
  assert.ok(vram.has(a) && !vram.has(other));
  assert.equal(vram.load(other), vram.load(a), 'another table for the same texels');
  assert.ok(vram.has(other));
  vram.clear();
  assert.equal(vram.free, QUAD_VRAM_BYTES);
  const page = () => ({ w: 504, h: 255, texels: new Uint16Array(504 * 255) });
  vram.load(page());
  vram.load(page());
  assert.throws(() => vram.load(page()), /needs 257056 bytes, 10176 are free/);
  for (const [w, h] of [
    [12, 8],
    [512, 8],
    [8, 256],
    [0, 8],
  ])
    assert.throws(() => vram.load(tex(16, w, h)), /8 to 504 wide/);
  assert.throws(() => vram.load({ ...tex(16), texels: new Uint8Array(3) }), /of 3 texels/);
  assert.throws(() => vram.load({ ...tex(16), colors: 32 }), /32 colors/);
  const past = { ...tex(16), texels: new Uint8Array(160).fill(16) };
  assert.throws(() => vram.load(past), /texel 16 of 16/);
  assert.throws(() => new QuadVram(-1), /-1 bytes/);
}

// Bad commands.
{
  const tex = solid(RED),
    q = start(tex);
  const at = box(0, 0, 8, 8);
  assert.throws(() => q.sprite(solid(RED), 0, 0), /not loaded/);
  assert.throws(() => q.quad(tex, at, { calc: 'add' }), /calc add/);
  assert.throws(() => q.quad(tex, at, { bank: -1 }), /bank -1/);
  const shade = [0, 1, 2, 3].map(() => [16, 16, 16]);
  assert.throws(() => q.quad(tex, at, { calc: 'shadow', gouraud: shade }), /no gouraud/);
  const fb = new SpriteBuffer(8, 8);
  const banked = { w: 8, h: 8, texels: new Uint8Array(64), colors: 64 };
  assert.throws(() => quad(fb, banked, at, { bank: 16 }), /bank 16 for 64/);
  assert.throws(() => quad(fb, { ...banked, table: new Uint16Array(3) }, at), /table of 3/);
  assert.throws(() => fb.setHole(0.5, 0, 1, 1), /hole/);
  assert.throws(() => paletteCode(2048), /code 2048/);
  assert.throws(() => paletteCode(0, { mix: 4 }), /select 4/);
  assert.throws(() => q.setOrigin(0.5, 0), /origin 0.5/);
  assert.throws(() => q.setClip(0, 0, -1, 1), /clip -1x1/);
  assert.throws(() => new QuadProcessor(513, 8), /at most 512x256/);
  assert.throws(() => new QuadProcessor(8, 8, 0), /commands 0/);
  const few = new QuadProcessor(8, 8, 2);
  few.begin();
  few.line(RED, P(0, 0), P(1, 1));
  few.line(RED, P(0, 0), P(1, 1));
  assert.throws(() => few.line(RED, P(0, 0), P(1, 1)), /more than 2 quad commands/);
  few.begin();
  few.line(RED, P(0, 0), P(1, 1));
  assert.equal(few.commands, 1);
}

// A plane between two sprites: each pixel's own priority and mix.
{
  const unit = new PlaneUnit(W, H),
    q = start();
  unit.colors.set([0, 0x1f, 0x3e0, 0x7c00]);
  unit.setScroll(0, {
    map: { width: 1, height: 1, size: 8, chars: Uint32Array.of(planeChar(0)) },
    cells: { colors: 16, pixels: new Uint8Array(64).fill(3) },
    priority: 4,
  });
  const strip = (c, x) => q.polygon(c, box(x, 0, 8, H));
  strip(paletteCode(1, { priority: 0 }), 0);
  strip(paletteCode(1, { priority: 1 }), 8);
  strip(paletteCode(2, { priority: 1, mix: 2 }), 16);
  strip(paletteCode(2, { priority: 2, mix: 1 }), 24);
  strip(quadColor(255, 255, 255), 32);
  q.end();
  const look = () => {
    const pic = unit.render(q.shown);
    return [0, 8, 16, 24, 32, 40].map((x) => [...pic.slice(x * 4, x * 4 + 3)]);
  };
  const [red, green, blue, white] = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 255],
  ];
  unit.setSprites({ priority: [2, 6, 0, 7], mix: [null, 15, 31, 0] });
  assert.deepEqual(look(), [blue, red, blue, blue, blue, blue], 'behind, before, mixed, not shown');
  unit.setSprites({ priority: [5, 3, 6, 7], mix: [null, 15, null, null] });
  assert.deepEqual(look(), [red, blue, blue, [0, 127, 127], white, blue]);
  unit.setSprites({ priority: 5 });
  assert.deepEqual(look(), [red, red, green, green, white, blue], 'all alike');
  assert.throws(() => unit.setSprites({ priority: [1, 2] }), /2 of 4/);
  assert.throws(() => unit.setSprites({ priority: [1, 2, 3, 8] }), /priority 8/);
}

// A frame of every command draws the same pixels on every engine.
{
  seed = 123;
  const q = new QuadProcessor(320, 224),
    unit = new PlaneUnit(320, 224);
  for (let i = 0; i < 2048; i++) unit.colors[i] = rand(32768);
  const table = Uint16Array.from({ length: 16 }, () => 0x8000 | rand(32768));
  const arts = [
    { w: 16, h: 16, texels: bytes(256, 16), table },
    { w: 24, h: 16, texels: bytes(384, 16), colors: 16 },
    { w: 16, h: 24, texels: bytes(384, 256), colors: 256 },
  ];
  for (const t of arts) q.vram.load(t);
  q.begin();
  q.setClip(60, 40, 200, 140);
  const corner = (x, y) => P(x + rand(60), y + rand(60));
  for (let i = 0; i < 400; i++) {
    const x = rand(300),
      y = rand(200);
    const at = [corner(x, y), corner(x + 40, y), corner(x + 40, y + 40), corner(x, y + 40)];
    const o = {
      calc: ['replace', 'half', 'blend', 'shadow'][rand(4)],
      mesh: !rand(6),
      ...[{}, { clip: 'inside' }, { clip: 'outside' }][rand(3)],
    };
    const tex = arts[rand(3)];
    const bank = paletteCode(rand(8) * 256, { priority: rand(4), mix: rand(4) });
    if (i % 4 === 0) q.polygon(0x8000 | rand(32768), at, o);
    else if (i % 4 === 1) q.outline(0x8000 | rand(32768), at, o);
    else q.quad(tex, at, 'colors' in tex ? { ...o, bank } : o);
  }
  q.end();
  unit.setSprites({ priority: [4, 1, 5, 2], mix: [null, 8, 15, 22] });
  unit.back = Array.from({ length: 224 }, (_, y) => y);
  const hash = createHash('sha256').update(unit.render(q.shown)).digest('hex').slice(0, 16);
  assert.equal(hash, 'f50377b1ed9241c9', 'scene hash');
}
console.log('PASS quad processor: tables, banks, calculations, memory, commands, priorities');
