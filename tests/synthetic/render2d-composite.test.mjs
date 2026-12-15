// render2d Phase 11: composite. Colour math (add / subtract / half, against the sub screen
// or a fixed colour), master brightness, 5-bit precision, mosaic, each checked against a
// small reference written out here; then options, errors and the GPU fallback.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import { Stage, StageGl, Image2d, rgba, tileset, tileMap } from '@rosie-engine/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);

const W = 32,
  H = 16;
const px = (bytes, x, y) => {
  const i = (y * W + x) * 4;
  return [bytes[i], bytes[i + 1], bytes[i + 2]];
};
const ch = (c) => [c & 255, (c >>> 8) & 255, (c >>> 16) & 255];

// The reference: one pixel's math, as the header describes it.
function ref(main, other, { subtract = false, half = false, bits = 8, bright = 15 } = {}) {
  const top = bits === 5 ? 31 : 255;
  const narrow = (v) => (bits === 5 ? v >> 3 : v);
  const widen = (v) => (bits === 5 ? (v << 3) | (v >> 2) : v);
  if (other === null && bright === 15) return ch(main); // nothing to do: left as it is
  return ch(main).map((m, k) => {
    let v = narrow(m);
    if (other !== null) {
      const o = narrow(ch(other)[k]);
      v = subtract ? Math.max(0, v - o) : v + o;
      if (half) v >>= 1;
      v = Math.min(top, v);
    }
    if (bright === 0) return 0;
    if (bright < 15) v = (v * (bright + 1)) >> 4;
    return widen(v);
  });
}

const A = rgba(200, 100, 30),
  B = rgba(90, 180, 250),
  F = rgba(40, 40, 40),
  BG = rgba(10, 20, 30);

// ---- math with a fixed colour, every mode and precision ----
for (const subtract of [false, true])
  for (const half of [false, true])
    for (const bits of [8, 5]) {
      const s = new Stage(W, H);
      s.begin(BG);
      s.composite({ math: { mode: subtract ? 'subtract' : 'add', half, fixed: F }, bits });
      s.rect(0, 0, 8, 8, A, { math: true });
      s.rect(8, 0, 8, 8, A); // not marked
      const p = s.render();
      const name = `${subtract ? 'sub' : 'add'} half ${half} bits ${bits}`;
      eq(px(p, 2, 2), ref(A, F, { subtract, half, bits }), name);
      eq(px(p, 10, 2), ch(A), `${name}: unmarked pixels are left alone`);
      eq(px(p, 20, 10), ch(BG), `${name}: the background only with background: true`);
    }

// ---- with the sub screen ----
{
  const s = new Stage(W, H);
  s.begin(BG);
  s.composite({ math: { with: 'sub', half: true, fixed: F, background: true } });
  s.rect(0, 0, 16, 16, A, { math: true });
  s.rect(4, 0, 4, 16, rgba(1, 2, 3), { layer: 1 }); // main, in front, no math
  s.rect(0, 0, 8, 8, B, { screen: 'sub' });
  s.rect(24, 0, 8, 8, B, { screen: 'both', math: true });
  const p = s.render();
  eq(px(p, 1, 1), ref(A, B, { half: true }), 'main + sub, halved');
  eq(px(p, 1, 12), ref(A, F), 'nothing on the sub screen: the fixed colour, not halved');
  eq(px(p, 5, 1), [1, 2, 3], 'a front pixel without math');
  eq(px(p, 20, 1), ref(BG, F), 'the background takes part');
  eq(px(p, 25, 1), ref(B, B, { half: true }), "'both' is on each screen");
  // Sub-screen commands are not drawn without math that uses them.
  s.begin(BG);
  s.rect(0, 0, 8, 8, B, { screen: 'sub' });
  eq(px(s.render(), 1, 1), ch(BG));
  s.begin(BG);
  s.composite({ math: { with: 'fixed', fixed: F } });
  s.rect(0, 0, 8, 8, B, { screen: 'sub' });
  eq(px(s.render(), 1, 1), ch(BG));
  // Per-line fixed colour.
  s.begin(BG);
  s.composite({
    math: { fixedLines: Array.from({ length: H }, (_, y) => rgba(y * 10, 0, 0)), background: true },
  });
  eq(
    [px(s.render(), 0, 3), px(s.render(), 0, 9)],
    [ref(BG, rgba(30, 0, 0)), ref(BG, rgba(90, 0, 0))],
  );
}

// ---- brightness ----
{
  const s = new Stage(W, H);
  for (const bits of [8, 5])
    for (const bright of [0, 1, 7, 14, 15]) {
      s.begin(BG);
      s.composite({ brightness: bright, bits });
      s.rect(0, 0, 4, 4, A);
      const p = s.render();
      eq(
        [px(p, 1, 1), px(p, 9, 9)],
        [ref(A, null, { bits, bright }), ref(BG, null, { bits, bright })],
        `brightness ${bright} bits ${bits}`,
      );
    }
  s.begin(BG);
  s.composite({
    brightness: Array.from({ length: H }, (_, y) => (y < 8 ? 15 : 3)),
    math: { fixed: F },
    bits: 5,
  });
  s.rect(0, 0, W, H, A, { math: true });
  const p = s.render();
  eq(
    [px(p, 0, 0), px(p, 0, 12)],
    [ref(A, F, { bits: 5 }), ref(A, F, { bits: 5, bright: 3 })],
    'per line, after the math',
  );
  // brightness 15 and no math: no change at all, even at 5 bits.
  s.begin(rgba(7, 7, 7));
  s.composite({ brightness: 15, bits: 5 });
  eq(px(s.render(), 0, 0), [7, 7, 7]);
  ok(!s.frame().software, 'nothing to do: still the GPU');
}

// ---- mosaic ----
{
  const art = new Image2d(13, 11);
  let seed = 3;
  for (let i = 0; i < art.pixels.length; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    art.pixels[i] = seed % 5 ? rgba(seed & 255, (seed >> 8) & 255, (seed >> 16) & 255) : 0;
  }
  for (const n of [2, 3, 4]) {
    const s = new Stage(W, H);
    s.begin(BG);
    s.image(art.frame(), 3, 2, { mosaic: n });
    const got = s.render().slice();
    // Reference: draw normally, then each pixel takes its block's top-left (or the background
    // where the art does not reach that corner).
    s.begin(BG);
    s.image(art.frame(), 3, 2);
    const plain = new Uint32Array(s.render().slice().buffer);
    const want = new Uint32Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const cx = x - (x % n),
          cy = y - (y % n);
        const inside =
          cx >= 3 && cy >= 2 && cx < 16 && cy < 13 && art.pixels[(cy - 2) * 13 + cx - 3] >>> 24;
        want[y * W + x] = inside ? plain[cy * W + cx] : (BG | 0xff000000) >>> 0;
      }
    eq(fnv32(got), fnv32(new Uint8Array(want.buffer)), `image, mosaic ${n}`);
  }
  // A tilemap with mosaic, clipped: blocks still count from the picture's corner.
  const ts = tileset(art, 4);
  const map = tileMap(
    8,
    4,
    Array.from({ length: 32 }, (_, i) => (i % 6) + 1),
  );
  const s = new Stage(W, H);
  s.begin(BG);
  s.clip(5, 3, 20, 10);
  s.tilemap(ts, map, { mosaic: 4, scrollX: 1 });
  const p = s.render();
  eq(px(p, 6, 5), px(p, 7, 7), 'same block');
  eq(px(p, 4, 5), ch(BG), 'outside the clip');
  // Alpha in a mosaic command: kept per pixel.
  s.begin(rgba(0, 0, 0));
  s.rect(0, 0, 8, 8, rgba(255, 255, 255), { mosaic: 2, alpha: 8 });
  const withMosaic = px(s.render(), 3, 3);
  s.begin(rgba(0, 0, 0));
  s.rect(0, 0, 8, 8, rgba(255, 255, 255), { alpha: 8 });
  eq(withMosaic, px(s.render(), 3, 3), 'the same weight as without mosaic');
  // mosaic with math marks the block's pixels.
  s.begin(BG);
  s.composite({ math: { fixed: F } });
  s.rect(0, 0, 4, 4, A, { mosaic: 2, math: true });
  eq(px(s.render(), 3, 3), ref(A, F));
  ok(s.frame().software);
}

// ---- options and errors ----
{
  const s = new Stage(W, H);
  s.begin();
  throws(
    () => s.rect(0, 0, 1, 1, 0, { screen: 'top' }),
    /screen must be 'main', 'sub' or 'both', not top/,
  );
  throws(() => s.rect(0, 0, 1, 1, 0, { mosaic: 17 }), /mosaic/);
  throws(() => s.composite({ bits: 6 }), /bits must be 5 or 8, not 6/);
  throws(() => s.composite({ math: { mode: 'multiply' } }), /math mode/);
  throws(() => s.composite({ math: { with: 'both' } }), /math with/);
  throws(
    () => s.composite({ math: { fixedLines: [1] } }),
    /fixedLines: 1 colours, one per row \(16\)/,
  );
  throws(() => s.composite({ brightness: 16 }), /brightness/);
  throws(() => s.composite({ brightness: [1] }), /brightness: 1 values, one per row \(16\)/);
  throws(() => s.composite({ brightness: new Array(H).fill(-1) }), /brightness line 0/);
  // The last call wins; math: null turns it off.
  s.begin(BG);
  s.composite({ math: { fixed: F, background: true } });
  s.composite({ math: null });
  eq(px(s.render(), 0, 0), ch(BG));
  throws(() => s.composite({}), /begin\(\)/);
  // begin forgets it.
  s.begin(BG);
  s.composite({ brightness: 0 });
  s.begin(BG);
  eq(px(s.render(), 0, 0), ch(BG));
  // A front-layer tilemap command keeps the options.
  s.begin(BG);
  const one = tileset(new Image2d(4, 4, new Uint32Array(16).fill(A)), 4);
  s.tilemap(one, tileMap(1, 1, [1], [0x40]), { frontLayer: 2, math: true, wrap: false });
  eq(
    s.frame().commands.map((c) => [c.layer, c.math]),
    [
      [0, true],
      [2, true],
    ],
  );
}

// ---- the GPU: frames that use the composite are drawn in software ----
{
  const calls = [];
  const gl = new Proxy(
    {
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
  const s = new Stage(W, H);
  const r = new StageGl(gl);
  for (const draw of [
    () => s.composite({ brightness: 4 }),
    () => s.composite({ math: { fixed: F } }),
    () => s.rect(0, 0, 4, 4, A, { mosaic: 2 }),
    () => s.rect(0, 0, 4, 4, A, { screen: 'both' }),
  ]) {
    s.begin(BG);
    draw();
    calls.length = 0;
    r.draw(s);
    ok(
      calls.some((c) => c[0] === 'texSubImage2D') &&
        !calls.some((c) => c[0] === 'drawArraysInstanced'),
    );
  }
}

console.log(`render2d composite: ${checks} checks`);
