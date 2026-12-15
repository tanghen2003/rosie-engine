// render2d's WebGL backend, the parts that run without a GPU: Stage.frame() (the draw list
// another backend reads), planFrame (batches, rows dropped by spritesPerLine, line pixels),
// and StageGl's calls against a recording fake WebGL2 context. The pictures themselves are
// compared with the software renderer in a browser: tests/browsers/webgl.mjs and
// demos/render2d-webgl.
import assert from 'node:assert/strict';
import { Stage, StageGl, Image2d, rgba, tileset, tileMap, planFrame } from '@rosie-engine/render2d';
import { STYLE_NES } from '@rosie-engine/nes/render2d';
import { STYLE_SNES } from '@rosie-engine/snes/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, m) => (assert.throws(f, m), checks++);

const WHITE = rgba(255, 255, 255);
const A = new Image2d(8, 8, new Uint32Array(64).fill(WHITE));
const B = new Image2d(4, 4, new Uint32Array(16).fill(rgba(255, 0, 0)));
const TS = tileset(new Image2d(16, 8, new Uint32Array(128).fill(WHITE)), 8);
const MAP = tileMap(4, 4, new Array(16).fill(1));

// ---- Stage.frame ----
{
  const s = new Stage(64, 32, { palette: { mode: 'enforce', colors: [0, WHITE] } });
  s.begin(rgba(1, 2, 3));
  s.image(A.frame(), 0, 0, { layer: 2 });
  s.rect(0, 0, 4, 4, WHITE, { layer: 1 });
  const f = s.frame();
  eq(
    [f.width, f.height, f.background, f.commands.map((c) => c.kind)],
    [64, 32, rgba(1, 2, 3), ['rect', 'image']],
    'sorted by layer',
  );
  eq(f.palette, [0, WHITE], 'an enforced palette goes to the backend');
  throws(() => s.rect(0, 0, 1, 1, WHITE), /begin\(\)/, 'frame() closes the frame like render()');
  ok(s.frame().commands === f.commands, 'calling it again gives the same list');
  eq(
    new Stage(8, 8, { palette: { mode: 'check', colors: [0] } }).frame().palette,
    null,
    'a checked palette is not applied',
  );
  eq(new Stage(256, 224, STYLE_SNES).frame().palette, 'bgr555');
  // render() after frame() still draws, and frame() after render() needs no second sort.
  s.begin();
  s.image(A.frame(), 2, 2);
  s.frame();
  const b = s.render();
  eq([b[(2 * 64 + 2) * 4], b[(2 * 64 + 2) * 4 + 3]], [255, 255]);
}

// ---- planFrame ----
const plan = (draw, w = 64, h = 32, style) => {
  const s = new Stage(w, h, style);
  s.begin();
  draw(s);
  return planFrame(s.frame());
};
{
  // Runs of the same image and clip are one instanced draw.
  const ops = plan((s) => {
    for (let i = 0; i < 5; i++) s.image(A.frame(), i * 8, 0);
    s.image(B.frame(), 0, 10);
    s.image(A.frame(), 0, 20);
    s.clip(0, 0, 10, 10);
    s.image(A.frame(), 0, 0);
  });
  eq(
    ops.map((o) => [o.op, o.count, o.image === A ? 'A' : 'B']),
    [
      ['images', 5, 'A'],
      ['images', 1, 'B'],
      ['images', 1, 'A'],
      ['images', 1, 'A'],
    ],
  );
  eq(ops[3].clip, { x0: 0, y0: 0, x1: 10, y1: 10 });
  eq(ops[0].data.length, 5 * 16);
  eq(
    Array.from(ops[0].data.subarray(16, 32)),
    [8, 0, 8, 8, 0, 0, 0, 0, 1, 0, 1, 16, 256, 256, 256, 0],
    'one instance: place, frame, flips, turn, scale, alpha, tint',
  );
  const t = plan((s) =>
    s.image(A.frame(), 3, 4, {
      flipX: true,
      angle: 1024,
      scale: 512,
      alpha: 7,
      tint: rgba(0, 127, 255),
    }),
  )[0];
  eq(
    Array.from(t.data),
    [3, 4, 8, 8, 0, 0, 1, 0, 0, 1, 2, 7, 1, 128, 256, 0],
    'a quarter turn, 2x, tint + 1',
  );
  // Tilemaps, rects and lines; rects and lines with the same clip share a draw.
  const mixed = plan((s) => {
    s.rect(1, 2, 3, 4, rgba(255, 0, 0), { alpha: 8 });
    s.line(0, 0, 3, 1, WHITE);
    s.tilemap(TS, MAP, { scrollX: 3 });
    s.rect(0, 0, 0, 5, WHITE); // empty: no draw
    s.rect(0, 0, 5, 5, WHITE, { alpha: 0 }); // invisible: no draw
    s.line(0, 0, 9, 9, WHITE, { alpha: 0 });
  });
  eq(
    mixed.map((o) => o.op),
    ['rects', 'tilemap'],
  );
  eq(mixed[0].count, 5, 'a rect and four line pixels');
  eq(Array.from(mixed[0].data.subarray(0, 8)), [1, 2, 3, 4, 1, 0, 0, 0.5]);
  eq(
    Array.from({ length: 4 }, (_, i) => Array.from(mixed[0].data.subarray(8 + i * 8, 10 + i * 8))),
    [
      [0, 0],
      [1, 0],
      [2, 1],
      [3, 1],
    ],
    'Bresenham, as the software renderer',
  );
  eq(mixed[1].command.scrollX, 3);
  // Line pixels outside the clip are left out; empty clips draw nothing.
  const clipped = plan((s) => {
    s.clip(0, 0, 2, 2);
    s.line(0, 0, 5, 0, WHITE);
    s.clip(5, 5, 0, 0);
    s.image(A.frame(), 0, 0);
    s.tilemap(TS, MAP);
  });
  eq([clipped.length, clipped[0].count], [1, 2]);
  eq(
    plan(() => {}),
    [],
    'nothing to draw',
  );
  // Rows dropped by spritesPerLine: an image becomes one draw per run of drawn rows.
  const style = { spritesPerLine: { mode: 'enforce', limit: 1 } };
  const rows = plan(
    (s) => {
      s.image(A.frame(), 0, 0); // behind: loses rows 2..3 and 6..7
      s.image(B.frame(), 20, 2, { scale: 256 }); // rows 2..5
      s.image(new Image2d(2, 2, new Uint32Array(4).fill(WHITE)).frame(), 30, 6); // rows 6..7
    },
    64,
    32,
    style,
  );
  const a = rows.filter((o) => o.image === A);
  eq(
    a.map((o) => [o.clip.y0, o.clip.y1]),
    [[0, 2]],
    'rows 2..7 are taken by the images in front',
  );
  const s2 = new Stage(64, 32, style);
  s2.begin();
  s2.image(A.frame(), 0, 0);
  s2.image(B.frame(), 20, 2);
  const split = planFrame(s2.frame()).filter((o) => o.image === A);
  eq(
    split.map((o) => [o.clip.y0, o.clip.y1]),
    [
      [0, 2],
      [6, 8],
    ],
    'two runs around the dropped rows',
  );
  // An image whose drawn rows all fall outside its clip draws nothing.
  const s3 = new Stage(64, 32, style);
  s3.begin();
  s3.clip(0, 2, 64, 4);
  s3.image(A.frame(), 0, 0);
  s3.clip();
  s3.image(B.frame(), 20, 2);
  eq(
    planFrame(s3.frame()).filter((o) => o.image === A),
    [],
  );
}

// ---- StageGl against a recording fake WebGL2 ----
function fakeGl({ compiles = true, links = true, maxTexture = 4096 } = {}) {
  const calls = [];
  const state = { lost: false };
  const consts = new Proxy({}, { get: (_, k) => (typeof k === 'string' ? `GL_${k}` : undefined) });
  const gl = new Proxy(
    {
      drawingBufferWidth: 512,
      drawingBufferHeight: 480,
      calls,
      state,
      createShader: () => ({}),
      createProgram: () => ({}),
      createBuffer: () => ({}),
      createVertexArray: () => ({}),
      createTexture: () => ({ texture: true }),
      createFramebuffer: () => ({}),
      canvas: new EventTarget(),
      isContextLost: () => state.lost,
      getShaderParameter: () => compiles,
      getProgramParameter: () => links,
      getShaderInfoLog: () => 'bad shader',
      getProgramInfoLog: () => null,
      getUniformLocation: (_, name) => ({ name }),
      getParameter: () => (state.lost ? null : maxTexture),
      readPixels: (x, y, w, h, f, t, out) => {
        // Rows bottom to top: row r holds the value r.
        for (let r = 0; r < h; r++) out.fill(r, r * w * 4, (r + 1) * w * 4);
        calls.push(['readPixels', w, h]);
      },
    },
    {
      get(t, k) {
        if (k in t) return t[k];
        if (typeof k === 'string' && /^[A-Z_0-9]+$/.test(k)) return consts[k];
        return (...args) => calls.push([k, ...args]);
      },
    },
  );
  return gl;
}
const named = (calls, name) => calls.filter((c) => c[0] === name);
{
  const gl = fakeGl();
  const r = new StageGl(gl);
  throws(() => r.readPixels(), /nothing drawn yet/);
  const s = new Stage(64, 32);
  s.begin(rgba(255, 0, 0));
  s.image(A.frame(), 0, 0);
  s.image(A.frame(), 8, 0);
  s.tilemap(TS, MAP);
  s.clip(4, 6, 10, 2);
  s.rect(0, 0, 4, 4, WHITE);
  gl.calls.length = 0;
  r.draw(s);
  eq(named(gl.calls, 'clearColor'), [['clearColor', 1, 0, 0, 1]], 'the background');
  eq(
    named(gl.calls, 'drawArraysInstanced').map((c) => c[4]),
    [2, 1],
    'two images in one draw, then the rect',
  );
  eq(named(gl.calls, 'drawArrays').length, 2, 'the tilemap and showing the picture');
  eq(
    named(gl.calls, 'scissor').at(-1),
    ['scissor', 4, 24, 10, 2],
    'clips become scissors (GL rows run upward)',
  );
  const uploads = named(gl.calls, 'texImage2D');
  eq(
    uploads.map((c) => [c[4], c[5]]),
    [
      [64, 32],
      [8, 8],
      [4, 4],
      [16, 8],
    ],
    'picture target, image, map, tileset',
  );
  eq(uploads[2][3], 'GL_R32UI', 'tile numbers and attributes as integers');
  eq(
    named(gl.calls, 'uniform1i')
      .filter((c) => c[1]?.name === 'mode')
      .map((c) => c[2]),
    [0],
    'no palette',
  );
  // Second frame: nothing uploaded again; refresh() uploads again.
  gl.calls.length = 0;
  s.begin();
  s.image(A.frame(), 0, 0);
  s.tilemap(TS, MAP);
  r.draw(s);
  eq(named(gl.calls, 'texImage2D').length, 0, 'textures are kept');
  r.refresh(A);
  r.refresh(MAP);
  r.refresh(B); // never uploaded: nothing to delete
  r.refresh(tileMap(1, 1));
  gl.calls.length = 0;
  s.begin();
  s.image(A.frame(), 0, 0);
  s.tilemap(TS, MAP);
  r.draw(s);
  eq(named(gl.calls, 'texImage2D').length, 2, 'refreshed image and map upload again');
  eq(named(gl.calls, 'deleteTexture').length, 0);
  // readPixels turns GL's bottom-up rows over.
  const px = r.readPixels();
  eq([px.length, px[0], px[31 * 64 * 4]], [64 * 32 * 4, 31, 0], 'top row first');
  // A new size makes a new target; palettes go to the present pass.
  const nes = new Stage(256, 240, STYLE_NES);
  nes.begin();
  gl.calls.length = 0;
  r.draw(nes);
  eq(named(gl.calls, 'deleteFramebuffer').length, 1, 'the old target is dropped');
  const pal = named(gl.calls, 'texImage2D').find((c) => c[4] === 64 && c[5] === 1);
  ok(pal && pal[9].length === 256, 'the palette as a row of 64 texels');
  eq(
    named(gl.calls, 'uniform1i')
      .filter((c) => ['mode', 'count'].includes(c[1]?.name))
      .map((c) => c[2]),
    [64, 1],
    'palette size, then mode',
  );
  gl.calls.length = 0;
  nes.begin();
  r.draw(nes);
  eq(named(gl.calls, 'texImage2D').length, 0, 'the palette texture is kept');
  const other = new Stage(256, 240, { palette: { mode: 'enforce', colors: [0, WHITE] } });
  other.begin();
  gl.calls.length = 0;
  r.draw(other);
  eq(named(gl.calls, 'deleteTexture').length, 1, 'another palette replaces it');
  const snes = new Stage(256, 224, STYLE_SNES);
  snes.begin();
  gl.calls.length = 0;
  r.draw(snes);
  eq(
    named(gl.calls, 'uniform1i')
      .filter((c) => c[1]?.name === 'mode')
      .map((c) => c[2]),
    [2],
    'bgr555 in the shader',
  );
  // Limits and failures.
  const small = new StageGl(fakeGl({ maxTexture: 2 }));
  const big = new Stage(16, 16);
  big.begin();
  big.tilemap(TS, MAP);
  throws(() => small.draw(big), /4x4 map is larger than this GPU's 2 texture limit/);
  const tiny = new StageGl(fakeGl({ maxTexture: 32 }));
  const wide = new Stage(8, 8, { palette: { mode: 'enforce', colors: NES64() } });
  wide.begin();
  throws(() => tiny.draw(wide), /64-colour palette is more than this GPU's 32/);
  throws(() => new StageGl(fakeGl({ compiles: false })), /StageGl shader: bad shader/);
  throws(() => new StageGl(fakeGl({ links: false })), /StageGl program: does not link/);
  // create(): null without WebGL2.
  eq(StageGl.create({ getContext: () => null }), null);
  ok(StageGl.create({ getContext: () => fakeGl() }) instanceof StageGl);
}
// ---- a lost WebGL context ----
{
  const gl = fakeGl();
  const lose = () => {
    gl.state.lost = true;
    const event = new Event('webglcontextlost', { cancelable: true });
    gl.canvas.dispatchEvent(event);
    return event;
  };
  const restore = () => {
    gl.state.lost = false;
    gl.canvas.dispatchEvent(new Event('webglcontextrestored'));
  };
  const r = new StageGl(gl);
  const s = new Stage(64, 32);
  const scene = () => {
    s.begin();
    s.image(A.frame(), 0, 0);
    s.tilemap(TS, MAP);
  };
  scene();
  gl.calls.length = 0;
  r.draw(s);
  const uploads = named(gl.calls, 'texImage2D').length;
  ok(lose().defaultPrevented, 'without this the browser never restores the context');
  gl.calls.length = 0;
  scene();
  r.draw(s);
  r.refresh(A);
  eq(gl.calls, [], 'nothing is drawn while it is lost');
  throws(() => s.rect(0, 0, 1, 1, WHITE), /begin\(\)/, 'the frame is closed all the same');
  throws(() => r.readPixels(), /context is lost/);
  restore();
  eq(named(gl.calls, 'linkProgram').length, 6, 'the programs are compiled again');
  eq(named(gl.calls, 'texImage2D').length, uploads, 'everything is uploaded again');
  eq(named(gl.calls, 'deleteTexture').length, 0, 'the lost objects are not touched');
  eq(named(gl.calls, 'drawArrays').length, 2, 'the last picture is shown without a draw');
  // Another StageGl on the context shares the programs; the one drawn last is shown again.
  const r2 = new StageGl(gl);
  const s2 = new Stage(16, 16);
  s2.begin();
  r2.draw(s2);
  lose();
  gl.calls.length = 0;
  restore();
  eq(named(gl.calls, 'viewport')[0].slice(3), [16, 16]);
  scene();
  r.draw(s);
  eq(named(gl.calls, 'linkProgram').length, 6, 'compiled once for both');
  // Made while the context is lost, or lost before anything was drawn: ready on restore.
  const late = fakeGl();
  late.state.lost = true;
  const r3 = new StageGl(late);
  late.state.lost = false;
  late.canvas.dispatchEvent(new Event('webglcontextrestored'));
  scene();
  r3.draw(s);
  eq(named(late.calls, 'drawArrays').length, 2);
  // Lost in the middle of a frame, before the event: no shader or size error.
  const sudden = fakeGl({ compiles: false, links: false });
  let asked = 0;
  Object.defineProperty(sudden.state, 'lost', { get: () => asked++ > 0 });
  const r4 = new StageGl(sudden);
  scene();
  r4.draw(s);
  ok(asked > 1);
}
function NES64() {
  return Array.from({ length: 64 }, (_, i) => rgba(i * 4, 0, 0));
}

console.log(`render2d gl: ${checks} checks`);
