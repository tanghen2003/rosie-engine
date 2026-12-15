// render2d Phase 7: stage.output() draws another RasterOutput (a virtual NES or SNES,
// another Stage) into a Stage as an image: exact copies, placement, options, style rules,
// replays, and the WebGL backend uploading the picture again each frame.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import { NesConsole } from '@rosie-engine/nes';
import { SnesConsole } from '@rosie-engine/snes';
import { Stage, StageGl, Image2d, rgba, planFrame, checkOnly } from '@rosie-engine/render2d';
import { STYLE_NES, NES_COLORS } from '@rosie-engine/nes/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);

const system = Array.from({ length: 64 }, (_, i) => [i * 4, 255 - i * 4, (i * 37) & 255]);
const px = (bytes, w, x, y) => Array.from(bytes.subarray((y * w + x) * 4, (y * w + x) * 4 + 4));
const nesColor = (i) => [...system[i], 255];
// The region (x, y, w, h) of a picture as its own bytes.
function region(bytes, W, x, y, w, h) {
  const out = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++)
    out.set(bytes.subarray(((y + r) * W + x) * 4, ((y + r) * W + x + w) * 4), r * w * 4);
  return out;
}

// ---- a NES picture, copied exactly ----
const nes = new NesConsole(system);
nes.ppu.write(0x3f00, 0x21); // backdrop
nes.ppu.chr.fill(0xff, 16, 24); // tile 1: colour 1
nes.ppu.write(0x3f01, 0x05);
for (let i = 0; i < 32; i += 3) nes.ppu.write(0x2000 + 32 * 4 + i, 1);
{
  const stage = new Stage(640, 360);
  stage.begin(rgba(0, 0, 40));
  stage.output(nes, 100, 50);
  const pic = stage.render();
  eq(
    Buffer.from(region(pic, 640, 100, 50, 256, 240)),
    Buffer.from(nes.render()),
    'the NES picture, pixel for pixel',
  );
  eq(px(pic, 640, 99, 50), [0, 0, 40, 255], 'left of it: the background');
  eq(px(pic, 640, 356, 289), [0, 0, 40, 255], 'past its corner: the background');
  eq(px(pic, 640, 100, 50), nesColor(0x21));
  eq(px(pic, 640, 100, 50 + 32), nesColor(0x05), 'a background tile');
  eq(stage.violations, [], 'no rules, no reports');
}

// ---- options: scale, layers, alpha, flips, clip, world coordinates ----
{
  const stage = new Stage(640, 480);
  stage.begin();
  stage.output(nes, 0, 0, { scale: 512 }); // 2x about its centre: 512x480 from (-128, -120)
  stage.rect(0, 0, 10, 10, rgba(255, 255, 255), { layer: 1 });
  stage.rect(0, 0, 10, 10, rgba(255, 0, 0), { layer: -1 });
  const pic = stage.render();
  eq(px(pic, 640, 5, 5), [255, 255, 255, 255], 'a higher layer draws over it');
  eq(px(pic, 640, 12, 0), px(pic, 640, 13, 0), '2x: pixels come in pairs');
  eq(px(pic, 640, 300, 300), nesColor(0x21), 'the scaled picture reaches (383, 359)');
  eq(px(pic, 640, 384, 0), [0, 0, 0, 255], 'past the scaled picture');
  stage.begin(rgba(0, 0, 0));
  stage.output(nes, 0, 0, { alpha: 8 });
  eq(px(stage.render(), 640, 0, 0), [66, 61, 98, 255], 'half of (132, 123, 197) over black');
  stage.begin();
  stage.output(nes, 0, 0, { flipY: true });
  eq(px(stage.render(), 640, 0, 239 - 32), nesColor(0x05), 'flipped upside down');
  stage.begin(rgba(1, 2, 3));
  stage.clip(10, 10, 20, 20);
  stage.view(-200, -100);
  stage.output(nes, 0, 0);
  const c = stage.render();
  eq(
    [px(c, 640, 205, 105), px(c, 640, 9, 10)],
    [
      [1, 2, 3, 255],
      [1, 2, 3, 255],
    ],
    'clipped',
  );
  stage.begin();
  stage.view(-30, 0);
  stage.output(nes, -20, 0);
  eq(px(stage.render(), 640, 10, 0), nesColor(0x21), 'world coordinates: at 10');
}

// ---- the picture is read when output() is called ----
{
  const stage = new Stage(256, 240);
  stage.begin();
  stage.output(nes, 0, 0);
  nes.ppu.write(0x3f00, 0x10);
  eq(px(stage.render(), 256, 0, 0), nesColor(0x21), 'later changes to the NES do not show');
  stage.begin();
  stage.output(nes, 0, 0);
  eq(px(stage.render(), 256, 0, 0), nesColor(0x10), 'the next frame shows them');
  nes.ppu.write(0x3f00, 0x21);
}

// ---- a SNES picture and a Stage inside a Stage ----
{
  const snes = new SnesConsole();
  snes.ppu.cgram[0] = 0x7c1f; // magenta backdrop (BGR555)
  snes.ppu.revisions.cgram++;
  const stage = new Stage(512, 448);
  stage.begin();
  stage.output(snes, 256, 224);
  const pic = stage.render();
  eq([snes.width, snes.height], [256, 224]);
  eq(
    Buffer.from(region(pic, 512, 256, 224, 256, 224)),
    Buffer.from(snes.render()),
    'the SNES picture, pixel for pixel',
  );
  const inner = new Stage(32, 16);
  inner.begin(rgba(9, 8, 7));
  inner.rect(4, 4, 2, 2, rgba(200, 100, 50));
  const outer = new Stage(64, 64);
  outer.begin();
  outer.output(inner, 10, 20);
  const o = outer.render();
  eq(
    [px(o, 64, 10, 20), px(o, 64, 14, 24), px(o, 64, 42, 20)],
    [
      [9, 8, 7, 255],
      [200, 100, 50, 255],
      [0, 0, 0, 255],
    ],
    'a Stage in a Stage',
  );
  outer.begin();
  throws(() => outer.output(outer, 0, 0), /cannot draw itself/);
}

// ---- sources that change size, or give the wrong number of bytes ----
{
  let w = 4;
  const src = {
    get width() {
      return w;
    },
    height: 2,
    render: () => new Uint8ClampedArray(w * 2 * 4).fill(255),
  };
  const stage = new Stage(16, 16);
  stage.begin();
  stage.output(src, 0, 0);
  w = 6;
  stage.output(src, 0, 4);
  const p = stage.render();
  eq(
    [px(p, 16, 3, 0)[0], px(p, 16, 4, 0)[0], px(p, 16, 5, 4)[0]],
    [255, 0, 255],
    'a new size makes a new picture',
  );
  stage.begin();
  throws(
    () => stage.output({ width: 2, height: 2, render: () => new Uint8ClampedArray(3) }, 0, 0),
    /3 bytes, expected 16 for 2x2/,
  );
  throws(() => stage.output(src, 0.5, 0), /x/);
  stage.render();
  throws(() => stage.output(src, 0, 0), /begin\(\)/, 'outside a frame');
}

// ---- style rules: an output is an image but not a sprite ----
{
  const strip = new NesConsole(system);
  const tiny = { width: 8, height: 8, render: () => new Uint8ClampedArray(256).fill(255) };
  const s = new Stage(256, 240, checkOnly({ ...STYLE_NES, palette: undefined }));
  s.begin();
  for (let i = 0; i < 12; i++) s.output(tiny, i * 10, 0);
  eq(s.violations, [], 'twelve outputs on a line are not sprites');
  s.begin();
  for (let i = 0; i < 12; i++) s.output(tiny, i * 10, 0, { sprite: true });
  eq(
    s.violations.map((v) => v.rule),
    ['spritesPerLine'],
    'unless sprite: true',
  );
  s.begin();
  s.output(strip, 0, 0, { scale: 512 });
  eq(
    s.violations.map((v) => v.rule),
    ['scale'],
    'scaling an output is reported like an image',
  );
  // With the real NES colours as its system palette, a NES picture is already in the
  // NES palette.
  const real = new NesConsole(NES_COLORS.map((c) => [c & 255, (c >>> 8) & 255, (c >>> 16) & 255]));
  real.ppu.write(0x3f00, 0x16);
  const nesStage = new Stage(256, 240, STYLE_NES);
  nesStage.begin();
  nesStage.output(real, 0, 0);
  eq(nesStage.violations, [], 'nothing to report');
  eq(px(nesStage.render(), 256, 0, 0), [0xf8, 0x38, 0, 255]);
}

// ---- a game that presents a NES into a Stage: the picture follows the state ----
{
  const n = new NesConsole(system);
  const present = (state, stage) => {
    n.ppu.write(0x3f00, state.t % 64);
    stage.begin(rgba(20, 20, 20));
    stage.output(n, (state.t * 3) % 300, 40, { scale: 256 + (state.t % 3) * 128 });
    stage.rect(0, 0, 640, 8, rgba(255, 255, 0), { layer: 1 });
  };
  const stage = new Stage(640, 360);
  const hashes = [];
  for (let t = 0; t < 40; t++) {
    present({ t }, stage);
    hashes.push(fnv32(stage.render()));
  }
  // Going back (as rewind and rollback do) and presenting again gives the same pictures.
  const again = [];
  for (const t of [39, 7, 22, 0]) {
    present({ t }, stage);
    again.push(fnv32(stage.render()));
  }
  eq(again, [hashes[39], hashes[7], hashes[22], hashes[0]], 'present again after going back');
  ok(new Set(hashes).size > 30, 'the frames differ');
}

// ---- the WebGL backend: outputs are uploaded again every frame ----
function fakeGl() {
  const calls = [];
  return new Proxy(
    {
      calls,
      drawingBufferWidth: 64,
      drawingBufferHeight: 64,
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
  const src = { width: 8, height: 8, render: () => new Uint8ClampedArray(256).fill(255) };
  const still = new Image2d(4, 4, new Uint32Array(16).fill(rgba(255, 0, 0)));
  const stage = new Stage(64, 64);
  const frame = () => {
    stage.begin();
    stage.output(src, 0, 0);
    stage.output(src, 20, 0); // the same picture twice: one upload
    stage.image(still.frame(), 40, 0);
  };
  frame();
  const ops = planFrame(stage.frame());
  eq(
    ops.map((o) => [o.op, o.count, o.live]),
    [
      ['images', 2, true],
      ['images', 1, false],
    ],
    'both outputs in one draw, marked live',
  );
  const gl = fakeGl();
  const r = new StageGl(gl);
  const uploads = () => gl.calls.filter((c) => c[0] === 'texImage2D').map((c) => `${c[4]}x${c[5]}`);
  frame();
  r.draw(stage);
  eq(uploads(), ['64x64', '8x8', '4x4'], 'first frame: target, output, image');
  gl.calls.length = 0;
  frame();
  r.draw(stage);
  eq(uploads(), ['8x8'], 'next frame: only the output again');
  eq(gl.calls.filter((c) => c[0] === 'deleteTexture').length, 1, 'its old texture is freed');
}

console.log(`render2d output: ${checks} checks`);
