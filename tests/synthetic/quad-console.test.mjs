// The quad console: what a snapshot brings back (also through JSON and into a new session),
// what snapshots share, rewinding a game, and each hardware rule at its limit and past it.
import assert from 'node:assert/strict';
import { GameHarness } from '@rosie-engine/core';
import {
  ArrayBook,
  PlaneUnit,
  QUAD_LIMITS_LOOSE,
  QUAD_LIMITS_STRICT,
  QuadConsole,
  QuadProcessor,
  paletteCode,
  planeChar,
  quadColor,
  quadViolations,
} from '@rosie-engine/quad';

const P = (x, y) => ({ x, y });
const box = (x, y, w, h) => [P(x, y), P(x + w - 1, y), P(x + w - 1, y + h - 1), P(x, y + h - 1)];
let seed = 3;
const rand = (n) => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % n;
};
const bytes = (n, max) => Uint8Array.from({ length: n }, () => rand(max));
const words = (n) => Uint16Array.from({ length: n }, () => 0x8000 | rand(32768));
const json = (v) => JSON.parse(JSON.stringify(v));
const W = 96,
  H = 64;
const small = (o) => new QuadConsole({ width: W, height: H, ...o });
const plane = (colors = 16) => ({
  map: { width: 16, height: 16, size: 8, chars: Uint32Array.from({ length: 256 }, () => rand(8)) },
  cells: { colors, pixels: bytes(512, 16) },
});

// Art made the same way every time, as a game that starts again makes it.
const makeArt = () => {
  seed = 9;
  return {
    table: { w: 16, h: 16, texels: bytes(256, 16), table: words(16) },
    direct: { w: 8, h: 8, texels: words(64) },
    bank: { w: 8, h: 8, texels: bytes(64, 16), colors: 16 },
    far: plane(),
    near: plane(256),
    floor: plane(),
  };
};
const sprites = (out, art) => {
  out.begin();
  out.sprites.sprite(art.table, 4, 4);
  out.sprites.quad(art.direct, [P(40, 5), P(80, 12), P(70, 50), P(36, 40)], { calc: 'half' });
  out.sprites.sprite(art.bank, 30, 30, { bank: paletteCode(32, { priority: 1, mix: 2 }) });
  out.end();
};
// Every setting there is, none at its default.
const setUp = (out, art) => {
  const p = out.planes;
  for (const t of [art.table, art.direct, art.bank]) out.sprites.vram.load(t);
  for (let i = 0; i < 2048; i++) p.colors[i] = (i * 1237) & 0x7fff;
  p.back = Uint16Array.from({ length: H }, (_, y) => y * 300);
  p.backOffset = 'b';
  p.lineColor = Array.from({ length: H }, (_, y) => y * 100);
  p.setScroll(0, {
    ...art.far,
    priority: 3,
    mix: 10,
    lineColor: true,
    scrollX: 5,
    lineX: Int16Array.from({ length: H }, (_, y) => y % 7),
    columnY: Array.from({ length: W / 8 }, (_, x) => x),
    window: { w0: 'inside' },
  });
  p.setScroll(2, { ...art.near, priority: 2, offset: 'a', mix: 20, mixWindow: { w1: 'outside' } });
  p.setRotation(0, { ...art.floor, priority: 1, lineScale: Array(H).fill(null).fill(90000, 20) });
  p.setWindow(0, { left: 60, right: 80 });
  p.setWindow(1, { lines: Array.from({ length: H }, (_, y) => ({ left: y, right: y + 30 })) });
  p.setOffset('a', [30, -20, 10]);
  p.setOffset('b', [-10, 5, 0]);
  p.setSprites({ priority: [4, 2, 4, 4], mix: [null, 5, 12, 5] });
  sprites(out, art);
};
// Changes everything a snapshot holds.
const upset = (out, art) => {
  const p = out.planes;
  for (const a of [art.table.texels, art.table.table, art.direct.texels, art.bank.texels])
    a.fill(0);
  for (const o of [art.far, art.near, art.floor]) {
    o.map.chars.fill(0);
    o.cells.pixels.fill(1);
  }
  p.colors.fill(77);
  [p.back, p.backOffset, p.lineColor, p.add] = [5, null, 6, true];
  for (let i = 0; i < 4; i++) p.setScroll(i, null);
  p.setRotation(0, null);
  for (const i of [0, 1]) {
    p.setWindow(i, null);
    p.setOffset('ab'[i], [0, 0, 0]);
  }
  p.setSprites({ priority: 7 });
  out.sprites.vram.clear();
  out.begin(0xffff);
  out.end();
};

// A snapshot brings everything back: at once with the pictures kept, else with the next
// frame's sprites. As it is and through JSON.
for (const copy of [(s) => s, structuredClone, json]) {
  const art = makeArt(),
    out = small({ keepPictures: true });
  setUp(out, art);
  const want = out.render().slice(),
    used = out.sprites.vram.used,
    s = copy(out.snapshot()),
    again = json(s);
  upset(out, art);
  assert.notDeepEqual(out.render(), want);
  out.restore(s);
  assert.deepEqual(out.render(), want);
  assert.equal(out.sprites.vram.used, used);
  assert.deepEqual(json(s), again, 'a restored snapshot is not changed');
  assert.deepEqual(json(out.snapshot()), again, 'and is taken again the same');
  sprites(out, art);
  assert.deepEqual(out.render(), want);

  const bare = small();
  setUp(bare, art);
  const t = copy(bare.snapshot());
  assert.equal(t.sprites.picture, null);
  bare.begin(quadColor(255, 0, 0));
  bare.end();
  bare.restore(t);
  assert.ok(bare.sprites.shown.pixels.every((c) => c === 0));
  sprites(bare, art);
  assert.deepEqual(bare.render(), want);
}

// Into a new session: arrays are known by what was first in them. The snapshot's contents
// go into the game's arrays whether it shows them before or after, in any order.
{
  const art = makeArt(),
    out = small({ keepPictures: true });
  setUp(out, art);
  art.table.table.set(words(15), 1);
  art.far.map.chars[40] = planeChar(3, { flipX: true });
  out.planes.setScroll(1, { ...art.near, priority: 1, scrollX: 9 });
  sprites(out, art);
  const want = out.render().slice(),
    s = json(out.snapshot());
  for (const when of ['before', 'after']) {
    const next = small({ keepPictures: true }),
      art2 = makeArt();
    const show = () => {
      for (const t of [art2.bank, art2.table, art2.direct]) next.sprites.vram.load(t);
      next.planes.setScroll(3, { ...art2.floor, priority: 1 });
      next.planes.setScroll(0, { ...art2.far, priority: 1 });
    };
    if (when === 'before') show();
    next.restore(s);
    assert.deepEqual(next.render(), want, when);
    assert.deepEqual(json(next.snapshot()), s, when);
    if (when === 'after') {
      assert.throws(() => sprites(next, art2), /not loaded/);
      show();
      next.sprites.end();
    }
    assert.deepEqual(art2.table.table, art.table.table);
    assert.deepEqual(art2.far.map.chars, art.far.map.chars);
    assert.equal(next.sprites.vram.used, s.sprites.vram.used, 'no room taken twice');
    next.restore(s);
    sprites(next, art2);
    assert.deepEqual(next.render(), want);
  }
}

// Snapshots share what did not change.
{
  const book = new ArrayBook();
  const a = words(5000),
    wide = Uint32Array.of(0, 1, 0x80000000, 0xffffffff, 0x12345678);
  book.add(a);
  const one = book.save([a, a, wide]);
  assert.equal(one.length, 2);
  a[3000] ^= 1;
  const two = book.save([a]);
  const changed = two[0].blocks.filter((b, i) => b !== one[0].blocks[i]);
  assert.deepEqual([two[0].blocks.length, changed.length], [5, 1]);
  const now = a.slice();
  wide.fill(7);
  book.load(one);
  assert.equal(a[3000], now[3000] ^ 1);
  assert.deepEqual([...wide], [0, 1, 0x80000000, 0xffffffff, 0x12345678]);
  book.load(two);
  assert.deepEqual(a, now);
  // Arrays that do not start or end on four bytes are compared as well.
  for (const [from, length] of [
    [1, 1500],
    [0, 1501],
    [2, 1024],
  ]) {
    const part = new Uint8Array(2000).subarray(from, from + length);
    book.add(part);
    for (const at of [0, 1, length - 1]) {
      const before = book.save([part]);
      part[at] = 9;
      const after = book.save([part]);
      assert.notDeepEqual(after, before);
      book.load(before);
      assert.equal(part[at], 0);
      book.load(after);
      assert.equal(part[at], 9);
    }
  }
  // Zeros take no room; equal arrays are told apart by the order they come in.
  const [z, y] = [new Uint8Array(3000), new Uint8Array(3000)];
  assert.notEqual(book.add(z), book.add(y));
  assert.equal(book.add(z), book.nameOf(z));
  assert.deepEqual(book.save([z])[0].blocks, ['', '', '']);
  wide.fill(0);
  assert.deepEqual(book.save([wide])[0].blocks, ['']);
  // Damaged ones are refused.
  const [good] = json(one);
  for (const bad of [
    { ...good, bits: 9 },
    { ...good, blocks: [] },
    { ...good, blocks: [...good.blocks.slice(0, 4), 'x'] },
    { ...good, length: 4999 },
    { ...good, name: 5 },
  ])
    assert.throws(() => book.load([bad]), RangeError);
  assert.throws(() => book.get('nobody'), /without array nobody/);
}

// A game that cycles a table, changes its map and swaps its textures, rewound and played
// again: every frame is the one it was.
{
  const art = makeArt();
  const game = {
    init: () => ({ t: 0, level: 0 }),
    step: (s, input) => {
      s.t++;
      if (input) s.level ^= 1;
      return [];
    },
    // Writes only what changes from frame to frame.
    present: (s, _events, out) => {
      const first = s.t === 1;
      if (first) setUp(out, art);
      art.table.table[1 + (s.t % 15)] ^= 0x1234;
      art.far.map.chars[s.t * 3] = planeChar(s.t % 8);
      if (s.t % 10 === 0) {
        out.sprites.vram.clear();
        const list = [art.table, art.direct, art.bank];
        for (const t of s.level ? list : list.reverse()) out.sprites.vram.load(t);
      }
      sprites(out, art);
    },
    snapshot: (s) => ({ ...s }),
    restore: (d) => d,
  };
  const out = small(),
    h = new GameHarness(game, out, 1);
  const seen = [],
    saves = [];
  const play = () => h.advance(h.frame % 7 === 0 ? 1 : 0);
  for (let i = 0; i < 60; i++) {
    play();
    seen.push(out.render().slice());
    saves.push(h.snapshot({ tape: false }));
  }
  for (const back of [45, 20, 1]) {
    h.rewindTo(saves[back - 1]);
    while (h.frame < 60) {
      play();
      assert.deepEqual(out.render(), seen[h.frame - 1], `frame ${h.frame} from ${back}`);
    }
  }
}

// What cannot be taken or restored.
{
  const out = small();
  out.begin();
  assert.throws(() => out.snapshot(), /between begin/);
  out.end();
  const s = out.snapshot();
  assert.throws(() => out.restore({ ...s, version: 99 }), /newer/);
  assert.throws(() => out.restore(null), RangeError);
  assert.throws(() => new QuadConsole().restore(s), /96x64 planes/);
  const vram = { ...s.sprites.vram, used: 1 };
  assert.throws(() => out.restore({ ...s, sprites: { ...s.sprites, vram } }), /1 bytes used/);
  setUp(out, makeArt());
  const t = json(out.snapshot());
  const { chars } = t.planes.scrolls[0].map;
  t.planes.scrolls[0].cells.pixels = chars;
  assert.throws(() => out.restore(t), /plane arrays/);
  const u = json(out.snapshot());
  u.sprites.vram.arrays = u.planes.arrays;
  u.sprites.vram.places = [[chars, 0]];
  assert.throws(() => out.restore(u), /snapshot array/);
}

// The rules, each at its limit and past it.
{
  const broken = (frame, limits = QUAD_LIMITS_STRICT) => quadViolations(frame, limits);
  const frame = (draw, set, o) => {
    const out = new QuadConsole(o);
    out.begin();
    draw?.(out.sprites);
    out.end();
    set?.(out.planes);
    return out;
  };
  // [rule] for a frame, checking it breaks nothing else.
  const rules = (f, L) => broken(f, L).map((v) => v.rule);
  assert.deepEqual(rules(frame()), []);
  assert.deepEqual(rules(small()), ['resolution']);
  assert.deepEqual(broken(small())[0].message, 'picture 96x64 is not a display mode');

  // Budgets. A 10 x 10 polygon visits 100 pixels, or 600 when it reads them back.
  const red = quadColor(255, 0, 0);
  const square = (q, o) => q.polygon(red, box(5, 5, 10, 10), o);
  const two = frame((q) => (square(q), square(q, { calc: 'blend' })));
  assert.deepEqual(two.sprites.work.pixels, 200);
  const budget = (limit, o = {}) => ({ commands: { limit: 2 }, fill: { limit, ...o } });
  assert.deepEqual(rules(two, budget(700)), []);
  assert.deepEqual(broken(two, budget(699)), [
    { rule: 'fill', count: 700, message: '700 pixels of fill (at most 699)' },
  ]);
  assert.deepEqual(rules(two, budget(200, { mixed: 1 })), []);
  assert.deepEqual(rules(two, { commands: { limit: 1 } }), ['commands']);
  assert.deepEqual(
    rules(
      frame((q) => square(q, { calc: 'shadow' })),
      budget(599),
    ),
    ['fill'],
  );
  // A turned one visits the extra pixels too: 11 lines of 11 pixels and 10 extra ones.
  const turned = [P(20, 10), P(30, 20), P(20, 30), P(10, 20)];
  assert.equal(frame((q) => q.polygon(red, turned)).sprites.work.pixels, 11 * 21);
  const line = frame((q) => q.line(red, P(0, 0), P(9, 4)));
  assert.equal(line.sprites.work.pixels, 10);
  assert.deepEqual(Object.keys(QUAD_LIMITS_LOOSE), ['commands', 'fill']);

  // Corners, counted from the origin.
  const reach = (x) => frame((q) => (q.setOrigin(20, 0), q.line(red, P(0, 3), P(x - 20, 3))));
  assert.deepEqual(rules(reach(1023)), []);
  assert.deepEqual(rules(reach(-1024)), []);
  assert.deepEqual(broken(reach(1024)), [
    {
      rule: 'coordinates',
      count: 1,
      message: '1 commands with corners outside -1024..1023',
      x: 20,
      y: 3,
    },
  ]);
  assert.deepEqual(rules(reach(-1025)), ['coordinates']);

  // Shading palette codes: banks, codes in a table, plain codes. Copying and shadow are fine.
  const code = paletteCode(5),
    shades = [0, 0, 0, 0].map(() => [20, 20, 20]);
  const bank = { w: 8, h: 8, texels: new Uint8Array(64).fill(1), colors: 16 },
    table = (c) => ({ w: 8, h: 8, texels: bank.texels, table: new Uint16Array(16).fill(c) });
  const drawn = (tex, o) =>
    rules(frame((q) => (q.vram.load(tex), q.quad(tex, box(0, 0, 8, 8), o))));
  for (const o of [{ gouraud: shades }, { calc: 'half' }, { calc: 'blend' }]) {
    assert.deepEqual(drawn(bank, o), ['codes']);
    assert.deepEqual(drawn(table(code), o), ['codes']);
    assert.deepEqual(drawn(table(red), o), []);
    assert.deepEqual(rules(frame((q) => q.polygon(code, box(0, 0, 8, 8), o))), ['codes']);
    assert.deepEqual(rules(frame((q) => q.outline(red, box(0, 0, 8, 8), o))), []);
  }
  for (const o of [{}, { calc: 'shadow' }, { mesh: true }]) assert.deepEqual(drawn(bank, o), []);

  // Planes.
  const cells = (colors, n = 4) => ({ colors, pixels: new Uint8Array(64 * n) });
  const map = (side = 64) => ({
    width: side,
    height: side,
    size: 8,
    chars: new Uint32Array(side * side),
  });
  const scroll = (colors, o = {}) => ({ map: map(), cells: cells(colors), priority: 1, ...o });
  const planes = (list, rotation = []) =>
    frame(null, (p) => {
      list.forEach((o, i) => p.setScroll(i, o));
      rotation.forEach((o, i) => p.setRotation(i, o));
    });
  // 512 KiB: a 16 KiB map and 15872 cells of 32 bytes less 512.
  const full = (n) => planes([{ map: map(), cells: cells(16, n), priority: 1 }]);
  assert.deepEqual(rules(full(15872)), []);
  assert.deepEqual(rules(full(15873)), ['planeMemory']);
  const shared = scroll(16, { cells: cells(16, 15000) });
  assert.deepEqual(rules(planes([shared, { ...shared, scrollX: 4 }])), [], 'shared, counted once');
  assert.deepEqual(rules(full(15873), QUAD_LIMITS_LOOSE), []);

  // Reads: 32 for scroll planes alone, 16 beside a rotation plane.
  const big = scroll(2048),
    floor = { map: map(), cells: cells(16), priority: 1 };
  assert.deepEqual(rules(planes([big, big, scroll(256), scroll(256)])), []);
  assert.deepEqual(rules(planes([big, big, scroll(256), scroll(256)], [floor])), []);
  const columnY = new Int16Array(40);
  const message = (f) => broken(f)[0].message;
  const crowded = planes([{ ...big, columnY }, big, scroll(256), scroll(256)], [floor]);
  assert.deepEqual(rules(crowded), ['planeAccess']);
  assert.match(message(crowded), /^17 reads by scroll planes every eight pixels \(at most 16\)/);
  assert.deepEqual(rules(planes([big, big, scroll(256), { ...scroll(256), priority: 0 }])), []);
  // A rotation plane's cells past 128 KiB take a second bank.
  const large = { map: map(), cells: cells(16, 4097), priority: 1 };
  assert.match(message(planes([big, scroll(256), scroll(16)], [large])), /^10 reads .*at most 8/);
  const larger = { map: map(), cells: cells(16, 4097), priority: 1 };
  assert.match(message(planes([], [large, larger])), /need 6 of 4 memory banks/);
  assert.deepEqual(rules(planes([], [floor, { ...floor, map: map(), cells: cells(16) }])), []);

  // Made smaller: to a half with up to 256 colors, to a quarter with 16.
  const at = (stepX, colors, o) => [scroll(colors, { stepX, ...o }), null];
  for (const [list, want] of [
    [at(512, 256), null],
    [at(1024, 16), null],
    [at(257, 2048), /at 1\/2 has 2048 colors \(at most 256\)/],
    [at(513, 256), /at 1\/4 has 256 colors \(at most 16\)/],
    [[...at(512, 16), scroll(16)], null],
    [[...at(512, 256), scroll(16)], /scroll plane 0 at 1\/2 hides plane 2/],
    [[...at(1024, 16), scroll(16)], /scroll plane 0 at 1\/4 hides plane 2/],
    [[...at(1024, 16), null, scroll(16)], null],
    [[null, scroll(256, { stepX: 300 }), null, scroll(16)], /plane 1 at 1\/2 hides plane 3/],
    [at(256, 2048, { lineStepX: new Int16Array(224).fill(256).fill(300, 100) }), /at 1\/2 has/],
  ]) {
    const [v] = broken(planes(list)).filter((b) => b.rule === 'reduction');
    if (want) assert.match(v.message, want);
    else assert.equal(v, undefined);
  }

  // Rotation planes share nothing.
  assert.deepEqual(rules(planes([{ ...floor, map: map() }], [floor])), ['rotationData']);
  assert.deepEqual(rules(planes([], [floor, { ...floor }])), ['rotationData']);
  // The two chips on their own do as well as a console.
  const bare = { sprites: new QuadProcessor(), planes: new PlaneUnit() };
  assert.deepEqual(rules(bare), []);
}
console.log('PASS quad console: snapshots, sessions, rewinding, hardware rules');
