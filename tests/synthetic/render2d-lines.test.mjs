// render2d Phase 9: per-line parameters. lineScrollX / lineScrollY on tilemaps,
// paletteLines on indexed images and tilemaps, lineBackground; each checked against the
// same picture drawn one row at a time with clips. Then the style rules and WebGL.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import {
  Stage,
  StageGl,
  Image2d,
  IndexedImage,
  Palette,
  paletteLines,
  rgba,
  tileset,
  tileMap,
  tileAttr,
  planFrame,
  checkOnly,
} from '@rosie-engine/render2d';
import { STYLE_NES } from '@rosie-engine/nes/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);

let seed = 11;
const rnd = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
const W = 64,
  H = 48;
const px = (bytes, x, y) => {
  const i = (y * W + x) * 4;
  return (bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24)) >>> 0;
};

// Art: an RGBA tileset and an indexed one, a 12x10 map with attributes.
const rgbaTiles = new Image2d(32, 8);
for (let i = 0; i < rgbaTiles.pixels.length; i++)
  rgbaTiles.pixels[i] = rnd(5) ? rgba(rnd(256), rnd(256), rnd(256), rnd(3) ? 255 : 128) : 0;
const pal = new Palette(
  Array.from({ length: 32 }, (_, i) => (i % 8 ? rgba(i * 8, 255 - i * 8, i * 3) : 0)),
);
const idxTiles = new IndexedImage(32, 8, undefined, { palette: pal });
for (let i = 0; i < idxTiles.indices.length; i++) idxTiles.indices[i] = rnd(8);
const map = tileMap(
  12,
  10,
  Array.from({ length: 120 }, () => rnd(5)),
  Array.from({ length: 120 }, () =>
    tileAttr({ palette: rnd(4), flipX: !!rnd(2), flipY: !!rnd(2) }),
  ),
);
const lineX = Array.from({ length: H }, (_, y) =>
  y < 8 ? 0 : Math.round(6 * Math.sin(y / 3)) - 3,
);
const lineY = Array.from({ length: H }, (_, y) => (y < 20 ? 0 : -7 + (y % 4)));

// ---- lineScrollX / Y: the same as one clipped tilemap per row ----
for (const [name, ts, extra] of [
  ['RGBA', tileset(rgbaTiles, 8), {}],
  ['indexed', tileset(idxTiles, 8), { paletteSize: 8 }],
])
  for (const wrap of [true, false, 'x', 'y']) {
    const a = new Stage(W, H),
      b = new Stage(W, H);
    a.begin(rgba(5, 5, 5));
    b.begin(rgba(5, 5, 5));
    a.tilemap(ts, map, {
      scrollX: 3,
      scrollY: -2,
      wrap,
      lineScrollX: lineX,
      lineScrollY: lineY,
      ...extra,
    });
    for (let y = 0; y < H; y++) {
      b.clip(0, y, W, 1);
      b.tilemap(ts, map, { scrollX: 3 + lineX[y], scrollY: -2 + lineY[y], wrap, ...extra });
    }
    eq(fnv32(a.render()), fnv32(b.render()), `${name} tiles, wrap ${wrap}`);
  }
{
  const s = new Stage(W, H);
  s.begin();
  throws(
    () => s.tilemap(tileset(rgbaTiles, 8), map, { lineScrollX: [1, 2] }),
    /lineScrollX: 2 values, one per row \(48\)/,
  );
  throws(
    () => s.tilemap(tileset(rgbaTiles, 8), map, { lineScrollY: new Array(H).fill(0.5) }),
    /lineScrollY/,
  );
  // The arrays are copied: changing them later does not move the picture.
  const xs = new Array(H).fill(0);
  s.tilemap(tileset(rgbaTiles, 8), map, { lineScrollX: xs });
  const before = fnv32(s.render());
  s.begin();
  s.tilemap(tileset(rgbaTiles, 8), map, { lineScrollX: xs });
  xs.fill(5);
  eq(fnv32(s.render()), before, 'copied when added');
}

// ---- paletteLines: the same as one row at a time with the colours of that row ----
{
  const changes = [
    { line: 10, index: 1, color: rgba(255, 0, 0) },
    { line: 10, index: 1, color: rgba(0, 0, 255) }, // the same line: in order, the last wins
    { line: 3, index: 2, color: rgba(0, 255, 0) },
    { line: 30, index: 9, color: rgba(9, 9, 9, 100) },
    { line: 30, index: 2, color: rgba(1, 2, 3) },
  ];
  const lines = paletteLines(changes);
  eq(
    lines.changes.map((c) => c.line),
    [3, 10, 10, 30, 30],
    'sorted by line, otherwise in order',
  );
  const sprite = new IndexedImage(20, 30, undefined, { palette: pal });
  for (let i = 0; i < sprite.indices.length; i++) sprite.indices[i] = rnd(12);
  const rowPalette = (y) => {
    const p = new Palette(Array.from({ length: 32 }, (_, i) => pal.get(i)));
    for (const c of changes) if (c.line <= y) p.set(c.index, c.color);
    return p;
  };
  const draws = [
    (s, o) => s.image(sprite.frame(), 4, 2, o),
    (s, o) => s.image(sprite.frame(), 30, 10, { ...o, flipY: true, paletteOffset: 1 }),
    (s, o) => s.image(sprite.frame(), 20, 20, { ...o, angle: 500, scale: 300, alpha: 10 }),
    (s, o) => s.tilemap(tileset(idxTiles, 8), map, { ...o, paletteSize: 8, layer: -1 }),
  ];
  for (const [i, draw] of draws.entries()) {
    const a = new Stage(W, H),
      b = new Stage(W, H);
    a.begin(rgba(20, 20, 20));
    b.begin(rgba(20, 20, 20));
    draw(a, { paletteLines: lines });
    ok(a.frame().software, 'the frame is marked for the software renderer');
    for (let y = 0; y < H; y++) {
      b.clip(0, y, W, 1);
      draw(b, { palette: rowPalette(y) });
    }
    eq(fnv32(a.render()), fnv32(b.render()), `draw ${i}`);
  }
  const s = new Stage(W, H);
  s.begin();
  throws(
    () => s.image(new Image2d(2, 2).frame(), 0, 0, { paletteLines: lines }),
    /for indexed images/,
  );
  throws(
    () => s.tilemap(tileset(rgbaTiles, 8), map, { paletteLines: lines }),
    /for indexed tilesets/,
  );
  throws(() => paletteLines([{ line: 720, index: 0, color: 0 }]), /palette line 0/);
  throws(() => paletteLines([{ line: 0, index: 256, color: 0 }]), /palette line 0 index/);
  throws(() => paletteLines([{ line: 0, index: 0, color: -1 }]), /palette line 0 color/);
  // No changes: like no paletteLines at all.
  s.image(sprite.frame(), 0, 0, { paletteLines: paletteLines([]) });
  eq(s.frame().software, false);
  // The palette's own later changes do not reach a command, with or without lines.
  const own = new Palette([0, rgba(200, 0, 0), rgba(0, 200, 0)]);
  const dot = new IndexedImage(1, 2, new Uint8Array([1, 1]), { palette: own });
  s.begin();
  s.image(dot.frame(), 0, 0, {
    paletteLines: paletteLines([{ line: 1, index: 1, color: rgba(0, 0, 200) }]),
  });
  own.set(1, rgba(7, 7, 7));
  const p = s.render();
  eq([px(p, 0, 0), px(p, 0, 1)], [rgba(200, 0, 0), rgba(0, 0, 200)]);
}

// ---- lineBackground ----
{
  const s = new Stage(W, H);
  s.begin(rgba(1, 1, 1));
  const sky = Array.from({ length: H }, (_, y) => rgba(y * 4, 0, 255 - y * 4, 7));
  s.lineBackground(sky);
  s.rect(0, 0, 4, 4, rgba(255, 255, 255));
  const p = s.render();
  eq(
    [px(p, 10, 0), px(p, 10, 20), px(p, 2, 2)],
    [rgba(0, 0, 255), rgba(80, 0, 175), rgba(255, 255, 255)],
    'opaque, under the commands',
  );
  eq(Array.from(s.frame().backgroundLines.subarray(0, 2)), [rgba(0, 0, 255), rgba(4, 0, 251)]);
  s.begin(rgba(1, 1, 1));
  eq(
    [px(s.render(), 10, 20), s.frame().backgroundLines],
    [rgba(1, 1, 1), null],
    'begin forgets it',
  );
  s.begin();
  throws(() => s.lineBackground([1]), /lineBackground: 1 colours, one per row \(48\)/);
  s.render();
  throws(() => s.lineBackground(sky), /begin\(\)/);
  // A frame with only a line background still draws it.
  s.begin();
  s.lineBackground(sky);
  eq(px(s.render(), 0, 47), rgba(188, 0, 67));
}

// ---- style rules see the cells per-line scroll brings in ----
{
  const nesPal = new Palette(new Array(32).fill(rgba(9, 9, 9)));
  const art = new IndexedImage(16, 8, undefined, { palette: nesPal });
  art.set(8, 0, 9); // tile 2 uses index 9
  const m = tileMap(64, 1, new Array(64).fill(1));
  m.tiles[40] = 2; // off screen unless scrolled in
  const s = new Stage(256, 240, checkOnly(STYLE_NES));
  s.begin();
  s.tilemap(tileset(art, 8), m, { paletteSize: 4, wrap: false });
  eq(s.violations, [], 'cell 40 is off screen');
  // Scrolled in on row 100, below the one-row map: still not shown (the cells each row
  // shows, not every cell some scroll could reach).
  s.begin();
  const xs = new Array(240).fill(0);
  xs[100] = 120;
  s.tilemap(tileset(art, 8), m, { paletteSize: 4, wrap: false, lineScrollX: xs });
  eq(s.violations, [], 'row 100 is below the map');
  s.begin();
  xs[100] = 0;
  xs[3] = 120;
  s.tilemap(tileset(art, 8), m, { paletteSize: 4, wrap: false, lineScrollX: xs });
  eq(
    s.violations.map((v) => [v.rule, v.count]),
    [['colorsPerTile', 1]],
    'row 3 shows it',
  );
}

// ---- WebGL ----
function fakeGl() {
  const calls = [];
  return new Proxy(
    {
      calls,
      drawingBufferWidth: W,
      drawingBufferHeight: H,
      createShader: () => ({}),
      createProgram: () => ({}),
      createBuffer: () => ({}),
      createVertexArray: () => ({}),
      createTexture: () => ({}),
      createFramebuffer: () => ({}),
      canvas: new EventTarget(),
      isContextLost: () => false,
      getShaderParameter: () => true,
      getProgramParameter: () => true,
      getUniformLocation: (_, name) => ({ name }),
      getParameter: () => 4096,
    },
    {
      get(t, k) {
        if (k in t) return t[k];
        if (typeof k === 'string' && /^[A-Z_0-9]+$/.test(k)) return `GL_${k}`;
        return (...args) => calls.push([k, ...args]);
      },
    },
  );
}
{
  const s = new Stage(W, H);
  s.begin();
  s.lineBackground(Array.from({ length: H }, (_, y) => rgba(y, 0, 0)));
  s.tilemap(tileset(rgbaTiles, 8), map, { lineScrollX: lineX });
  const ops = planFrame(s.frame());
  eq(
    [ops[0].op, ops[0].count, Array.from(ops[0].data.subarray(8, 16))],
    ['rects', H, [0, 1, W, 1, Math.fround(1 / 255), 0, 0, 1]],
    'background rows first',
  );
  const gl = fakeGl();
  const r = new StageGl(gl);
  r.draw(s);
  const lineTex = gl.calls.find((c) => c[0] === 'texImage2D' && c[3] === 'GL_RG32I');
  eq(
    [lineTex[4], lineTex[5], lineTex[9][16], lineTex[9][17]],
    [1, H, lineX[8], 0],
    'one texel per row: x, y',
  );
  ok(gl.calls.some((c) => c[0] === 'uniform1i' && c[1].name === 'useLines' && c[2] === 1));
  eq(gl.calls.filter((c) => c[0] === 'deleteTexture').length, 1, 'freed after the frame');
  // paletteLines: the software picture, uploaded upside down for GL, and no draws.
  const sprite = new IndexedImage(2, 2, new Uint8Array([1, 1, 2, 2]), {
    palette: new Palette([0, rgba(255, 0, 0), rgba(0, 255, 0)]),
  });
  s.begin();
  s.image(sprite.frame(), 0, 0, {
    paletteLines: paletteLines([{ line: 1, index: 2, color: rgba(0, 0, 255) }]),
  });
  gl.calls.length = 0;
  r.draw(s);
  eq(gl.calls.filter((c) => c[0] === 'drawArraysInstanced').length, 0, 'nothing drawn on the GPU');
  const up = gl.calls.find((c) => c[0] === 'texSubImage2D');
  const bottomRowFirst = up[9];
  eq(
    [
      Array.from(bottomRowFirst.subarray((H - 1) * W * 4, (H - 1) * W * 4 + 4)),
      Array.from(bottomRowFirst.subarray((H - 2) * W * 4, (H - 2) * W * 4 + 4)),
    ],
    [
      [255, 0, 0, 255],
      [0, 0, 255, 255],
    ],
    'row 0 last, row 1 before it',
  );
  ok(
    gl.calls.some((c) => c[0] === 'drawArrays'),
    'shown',
  );
}

console.log(`render2d lines: ${checks} checks`);
