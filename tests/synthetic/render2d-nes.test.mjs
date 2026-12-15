// render2d Phase 13, NES: drawNesTo(nes, stage) against NesConsole.render(), pixel for
// pixel, over random PPU states: every mirroring, both pattern tables, scroll and scroll
// splits, 8x8 and 8x16 sprites, behind-background sprites, the per-line limit, the left-8
// clips, layers off, a wide and tall picture; then caching, options and errors.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import { NesConsole, NES_LINE_WRITES } from '@rosie-engine/nes';
import {
  drawNesTo,
  nesStageDraw,
  useNesRender2d,
  STYLE_NES_STRICT,
} from '@rosie-engine/nes/render2d';
import { Stage, StageGl, rgba, checkOnly } from '@rosie-engine/render2d';

// The PPU option that turns line writes on (randomize sets some).
const LW = { lineWrites: NES_LINE_WRITES };

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);

let seed = 1234;
const rnd = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
const system = Array.from({ length: 64 }, (_, i) => [
  (i * 37) & 255,
  (i * 91) & 255,
  (i * 53) & 255,
]);

function randomize(nes, { sprites16 = !!rnd(2) } = {}) {
  const ppu = nes.ppu;
  for (let i = 0; i < ppu.chr.length; i++) ppu.chr[i] = rnd(3) ? rnd(256) : 0;
  for (let i = 0; i < ppu.vram.length; i++) ppu.vram[i] = rnd(256);
  for (let i = 0; i < 32; i++) ppu.palette[i] = rnd(64);
  const oam = Array.from({ length: 256 }, () => rnd(256));
  // Crowd some lines to hit the 8-per-line limit.
  for (let i = 0; i < 64; i += 3) oam[i * 4] = 100 + (i & 7);
  ppu.setOamBytes(oam);
  for (let i = 0; i < 64; i++) {
    ppu.oamXHigh[i] = ppu.wide ? rnd(3) : 0;
    ppu.oamYHigh[i] = ppu.tall ? rnd(2) : 0;
  }
  ppu.control.backgroundTable = rnd(2);
  ppu.control.spriteTable = rnd(2);
  ppu.control.spriteHeight = sprites16 ? 16 : 8;
  ppu.mask.showBackground = rnd(6) !== 0;
  ppu.mask.showSprites = rnd(6) !== 0;
  ppu.mask.backgroundLeft = !!rnd(2);
  ppu.mask.spritesLeft = !!rnd(2);
  ppu.setScroll(rnd(1024), rnd(480));
  const splits = [];
  for (let line = 1 + rnd(40); line < ppu.height; line += 1 + rnd(70))
    splits.push({ line, x: rnd(1024) - 300, y: rnd(480) });
  ppu.setScrollSplits(splits);
  ppu.mask.greyscale = rnd(4) === 0;
  ppu.mask.emphasis = rnd(3) === 0 ? rnd(8) : 0;
  const writes = [];
  for (let line = 1 + rnd(60), n = rnd(3) ? 0 : rnd(7); n > 0 && line < ppu.height; n--) {
    const k = rnd(3);
    if (k === 0)
      writes.push({
        line,
        target: 'mask',
        mask: [
          { showBackground: !!rnd(2) },
          { showSprites: !!rnd(2) },
          { backgroundLeft: !!rnd(2), spritesLeft: !!rnd(2) },
          { greyscale: !!rnd(2) },
          { emphasis: rnd(8) },
        ][rnd(5)],
      });
    else if (k === 1)
      writes.push({ line, target: 'control', backgroundTable: rnd(2), spriteTable: rnd(2) });
    else writes.push({ line, target: 'palette', index: rnd(32), value: rnd(64) });
    line += rnd(40);
  }
  ppu.setLineWrites(writes);
  ppu.revisions.chr++;
  ppu.revisions.vram++;
}

function compare(nes, name, opts = {}) {
  const stage = new Stage(nes.width, nes.height);
  stage.begin();
  drawNesTo(nes, stage, opts);
  const got = fnv32(stage.render());
  const hit = nes.sprite0Hit;
  eq(got, fnv32(nes.render()), name);
  eq(hit, nes.renderer.sprite0Hit, `${name}: sprite-0 hit`);
  if (hit) hits++;
  if (nes.ppu.lineWrites.length) withWrites++;
  return stage;
}
let hits = 0,
  withWrites = 0;

// The translation keeps to the hardware rules of STYLE_NES_STRICT (the ones past the look):
// what the console draws, the strict style allows. Except colour changes by line writes
// (palette, greyscale, emphasis), which are paletteLines: the strict style reports them.
const NEW_RULES = [
  'spritesPerFrame',
  'spriteSizes',
  'tileCount',
  'paletteBlock',
  'backgroundLayers',
  'effects',
];
function strict(con, name) {
  const stage = new Stage(con.width, con.height, checkOnly(STYLE_NES_STRICT));
  stage.begin();
  drawNesTo(con, stage);
  const colourLines = con.ppu.lineWrites.some(
    (w) =>
      w.target === 'palette' ||
      (w.target === 'mask' && ('greyscale' in w.mask || 'emphasis' in w.mask)),
  );
  eq(
    stage.violations.filter(
      (v) => NEW_RULES.includes(v.rule) && !(colourLines && /paletteLines/.test(v.message)),
    ),
    [],
    `${name}: STYLE_NES_STRICT`,
  );
}

// ---- random states ----
for (const mirroring of ['horizontal', 'vertical', 'single0', 'single1', 'four'])
  for (let k = 0; k < 6; k++) {
    const nes = new NesConsole(system, mirroring, LW);
    randomize(nes);
    nes.spriteLimit = [true, false, 3][k % 3];
    compare(nes, `${mirroring} ${k}`);
    strict(nes, `${mirroring} ${k}`);
  }
for (const [w, h] of [
  [432, 240],
  [640, 360],
]) {
  const nes = new NesConsole(system, 'vertical', {
    width: w,
    height: h,
    ...LW,
  });
  for (let k = 0; k < 3; k++) {
    randomize(nes);
    nes.spriteLimit = 20;
    compare(nes, `${w}x${h} ${k}`);
  }
}

ok(hits >= 10, `random states hit sprite 0 (${hits} times)`);
ok(withWrites >= 8, `random states with line writes (${withWrites})`);

// ---- sprite-0 hit, by hand: the hardware-features cases, through drawTo ----
{
  const nes = new NesConsole(system, 'vertical', LW);
  const ppu = nes.ppu;
  ppu.write(0x0010 + 2, [0b00010000]); // tile 1: one opaque pixel at (3, 2)
  ppu.write(0x0020, [0xff, 0xff]); // tile 2: opaque rows 0 and 1
  ppu.write(0x2000 + 1 * 32 + 2, [1]); // cell (2, 1): pixel (19, 10)
  const hitOf = () => {
    const stage = new Stage(256, 240);
    stage.begin();
    drawNesTo(nes, stage);
    return nesStageDraw(nes).sprite0Hit;
  };
  eq(hitOf(), null, 'no sprite 0 over the background');
  ppu.setOamEntries([{ x: 14, y: 8, tile: 2, attr: 0x20, slot: 0 }]);
  eq(hitOf(), { x: 19, y: 10 }, 'hit even behind the background');
  ppu.setOamEntries([
    { x: 14, y: 8, tile: 0, attr: 0, slot: 0 },
    { x: 14, y: 8, tile: 2, attr: 0, slot: 1 },
  ]);
  eq(hitOf(), null, 'only sprite 0 counts');
  ppu.setOamEntries([{ x: 14, y: 8, tile: 2, attr: 0, slot: 0 }]);
  ppu.mask.showBackground = false;
  eq(hitOf(), null, 'background off: no hit');
  ppu.mask.showBackground = true;
  ppu.mask.showSprites = false;
  eq(hitOf(), null, 'sprites off: no hit');
  ppu.mask.showSprites = true;
  // A scroll from scanlineScroll moves the background pixel too.
  nes.renderOptions.scanlineScroll = () => ({ x: 1, y: 0 });
  eq(hitOf(), { x: 18, y: 10 }, 'scanlineScroll');
  nes.renderOptions = {};
  ppu.write(0x2000 + 1 * 32 + 2, [0]);
  ppu.write(0x2000 + 1 * 32 + 0, [1]); // pixel (3, 10)
  ppu.setOamEntries([{ x: 0, y: 8, tile: 2, attr: 0, slot: 0 }]);
  eq(hitOf(), { x: 3, y: 10 }, 'left edge, no clipping');
  ppu.mask.backgroundLeft = false;
  eq(hitOf(), null, 'left edge clipped');
  ppu.mask.backgroundLeft = true;
  // Never on the last column.
  ppu.write(0x2000 + 1 * 32 + 0, [0]);
  ppu.write(0x2000 + 1 * 32 + 31, [1]); // tile 1 at x 248: pixel (251, 10)
  ppu.setScroll(-4, 0); // moves it to x 255
  ppu.setOamEntries([{ x: 248, y: 8, tile: 2, attr: 0, slot: 0 }]);
  eq(hitOf(), null, 'not on x 255');
  ppu.setScroll(0, 0);
  eq(hitOf(), { x: 251, y: 10 });
  // The console reports whichever path drew last.
  nes.render();
  eq(nes.sprite0Hit, nes.renderer.sprite0Hit);
  useNesRender2d(nes);
  ppu.setScroll(-4, 0);
  nes.render();
  eq(nes.sprite0Hit, null, 'render() through render2d');
}

// ---- the sprite rules, by hand ----
{
  const nes = new NesConsole(system, 'vertical', LW);
  const ppu = nes.ppu;
  ppu.chr.fill(0xff, 0, 32); // tiles 0 and 1: colour 3 everywhere
  ppu.vram.fill(0);
  ppu.palette.set([1, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 0, 0, 0, 9]);
  ppu.revisions.chr++;
  ppu.revisions.vram++;
  // Sprite 0 behind the background, sprite 1 in front: sprite 0 still wins, so the
  // background shows where they overlap.
  ppu.setOamEntries([
    { slot: 0, x: 20, y: 20, tile: 0, attr: 0x20 },
    { slot: 1, x: 24, y: 20, tile: 0, attr: 0x01 },
  ]);
  ppu.mask.showBackground = true;
  ppu.mask.showSprites = true;
  const stage = compare(nes, 'behind wins');
  const p = new Uint32Array(stage.render().slice().buffer);
  const col = (i) => (rgba(...system[ppu.palette[i]]) | 0xff000000) >>> 0;
  eq([p[21 * 256 + 25], p[21 * 256 + 30]], [col(3), col(23)], 'background, then sprite 1');
  ppu.mask.showBackground = false;
  const q = new Uint32Array(compare(nes, 'no background').render().slice().buffer);
  eq(q[21 * 256 + 25], col(19), 'the behind sprite shows on the backdrop');
}

// ---- sprites as one image each (the usual case) ----
{
  // Few sprites, spread out: no line over the limit. Random attributes, so some states
  // have a sprite behind the background above an overlapping one in front (picked line by
  // line instead); the rest must draw one image per sprite.
  const paths = { images: 0, lines: 0, none: 0 };
  for (let n = 0; n < 160; n++) {
    const nes = new NesConsole(system, ['horizontal', 'vertical', 'single0', 'four'][n % 4], LW);
    randomize(nes, { sprites16: n % 3 === 0 });
    const ppu = nes.ppu;
    const oam = Array.from({ length: 256 }, () => 0xff);
    const k = 1 + rnd(24);
    for (let i = 0; i < k; i++) {
      oam[i * 4] = rnd(250);
      oam[i * 4 + 1] = rnd(256);
      oam[i * 4 + 2] = rnd(256);
      oam[i * 4 + 3] = rnd(256);
    }
    if (n % 5 === 0) for (let i = 0; i < k; i++) oam[i * 4 + 2] &= ~0x20; // all in front
    ppu.setOamBytes(oam);
    ppu.oamXHigh.fill(0);
    ppu.oamYHigh.fill(0);
    ppu.mask.showSprites = true;
    if (n % 2) ppu.setScrollSplits([]);
    compare(nes, `sparse sprites ${n}`, { spriteLimit: n % 7 === 0 ? false : true });
    paths[nesStageDraw(nes).spritePath]++;
  }
  ok(paths.images > 100, `most sparse states draw one image per sprite (${paths.images})`);
  ok(paths.lines > 0, 'some fall back to line by line');
  // The one case the layers cannot express: the lower OAM index behind the background.
  const nes = new NesConsole(system, 'vertical', LW);
  randomize(nes);
  nes.ppu.mask.showSprites = true;
  nes.ppu.setOamEntries([
    { slot: 0, x: 40, y: 40, tile: 1, attr: 0x20 },
    { slot: 1, x: 44, y: 42, tile: 2, attr: 0x00 },
  ]);
  compare(nes, 'behind above front');
  eq(nesStageDraw(nes).spritePath, 'lines', 'behind above front: line by line');
  nes.ppu.setOamEntries([
    { slot: 0, x: 40, y: 40, tile: 1, attr: 0x00 },
    { slot: 1, x: 44, y: 42, tile: 2, attr: 0x20 },
  ]);
  compare(nes, 'front above behind');
  eq(nesStageDraw(nes).spritePath, 'images', 'front above behind: images');
}

// ---- the GPU: nothing uploaded again while nothing changes ----
{
  const calls = [];
  const gl = new Proxy(
    {
      drawingBufferWidth: 256,
      drawingBufferHeight: 240,
      createShader: () => ({}),
      createProgram: () => (calls.push(['createProgram']), {}),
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
  const nes = new NesConsole(system, 'vertical', LW);
  randomize(nes);
  nes.ppu.setOamEntries([
    { slot: 0, x: 40, y: 40, tile: 1, attr: 0 },
    { slot: 1, x: 90, y: 100, tile: 2, attr: 0x61 },
  ]);
  nes.ppu.mask.showBackground = nes.ppu.mask.showSprites = true;
  const stage = new Stage(256, 240);
  const r = new StageGl(gl);
  const uploads = () => calls.filter((c) => c[0] === 'texImage2D').length;
  const frame = () => {
    stage.begin();
    drawNesTo(nes, stage);
    r.draw(stage);
  };
  frame();
  eq(nesStageDraw(nes).spritePath, 'images', 'GPU test: one image per sprite');
  const first = uploads();
  ok(first > 0, 'the first frame uploads pages, tiles and palette');
  nes.ppu.setOamEntries([
    { slot: 0, x: 41, y: 43, tile: 1, attr: 0 },
    { slot: 1, x: 92, y: 101, tile: 2, attr: 0x61 },
  ]);
  nes.ppu.setScroll(nes.ppu.scrollX + 3, nes.ppu.scrollY);
  frame();
  eq(uploads(), first, 'sprites moved and the picture scrolled: no upload');
  // Programs are compiled once per context: another StageGl on it compiles none.
  const programs = calls.filter((c) => c[0] === 'createProgram').length;
  new StageGl(gl).draw(stage);
  eq(calls.filter((c) => c[0] === 'createProgram').length, programs, 'programs shared');
}

// ---- caching and the GPU ----
{
  const nes = new NesConsole(system, 'vertical', LW);
  randomize(nes);
  nes.ppu.mask.showBackground = true;
  const stage = new Stage(256, 240);
  stage.begin();
  drawNesTo(nes, stage);
  // The background is pages: one image per nametable page, decoded once.
  const pageImages = () =>
    new Set(
      stage
        .frame()
        .commands.filter((c) => c.kind === 'image' && c.layer === 0)
        .map((c) => c.frame.image),
    );
  const draw = nesStageDraw(nes);
  const first = pageImages();
  const decoded = draw.decodedPages;
  ok(first.size >= 1 && first.size <= 4, 'one to four pages on screen');
  stage.begin();
  drawNesTo(nes, stage);
  eq(draw.decodedPages, decoded, 'unchanged: nothing decoded again');
  ok(
    [...pageImages()].every((i) => first.has(i)),
    'unchanged: the same page images',
  );
  // One byte of every page changed: those pages are decoded again.
  // (Mirrored tables share a physical page: change each page once.)
  for (const at of new Set([0, 1, 2, 3].map((t) => nes.ppu.tableOffset(t))))
    nes.ppu.vram[at + 5] ^= 1;
  stage.begin();
  drawNesTo(nes, stage);
  ok(draw.decodedPages > decoded, 'a changed page is decoded again');
  ok(
    [...pageImages()].every((i) => !first.has(i)),
    'changed: new page images',
  );
  const after = draw.decodedPages;
  nes.ppu.revisions.chr++;
  stage.begin();
  drawNesTo(nes, stage);
  ok(draw.decodedPages > after, 'new CHR: pages decoded again');
  eq(fnv32(stage.render()), fnv32(nes.render()), 'pages after changes');
  // A per-line effect (more than 16 scroll bands): one tilemap instead.
  nes.ppu.setScrollSplits(
    Array.from({ length: 40 }, (_, i) => ({ line: i * 5 + 1, x: i * 3, y: i })),
  );
  const tm = compare(nes, 'per-line scroll');
  ok(
    tm.frame().commands.some((c) => c.kind === 'tilemap'),
    'per-line scroll: a tilemap',
  );
  stage.begin();
  drawNesTo(nes, stage);
  // Frames with only these commands stay on the GPU; sprite planes are uploaded each frame.
  nes.ppu.mask.showSprites = true;
  stage.begin();
  drawNesTo(nes, stage);
  const f = stage.frame();
  ok(!f.software);
  ok(f.commands.filter((c) => c.kind === 'image').every((c) => c.live));
  // layer moves everything; drawTo can share the frame with other drawing.
  stage.begin();
  drawNesTo(nes, stage, { layer: 10 });
  eq(
    [...new Set(stage.frame().commands.map((c) => c.layer))].sort((a, b) => a - b),
    [8, 9, 10, 11].filter((l) => stage.frame().commands.some((c) => c.layer === l)),
  );
  stage.begin();
  stage.view(30, 40);
  stage.clip(1, 1, 2, 2);
  drawNesTo(nes, stage);
  stage.rect(0, 0, 4, 4, rgba(1, 2, 3), { layer: 20 });
  const p = new Uint32Array(stage.render().slice().buffer);
  const n = new Uint32Array(nes.render().slice().buffer);
  eq(
    [p[0], p[300]],
    [(rgba(1, 2, 3) | 0xff000000) >>> 0, n[300]],
    'view and clip reset; the rect on top',
  );
  eq(nesStageDraw(nes).droppedSprites, nes.renderer.droppedSprites, 'the same sprites dropped');
  throws(() => drawNesTo(nes, new Stage(256, 224)), /the Stage is 256x224, the PPU 256x240/);
  // A GPU backend draws the NES frame (fake GL: it only has to run).
  const gl = new Proxy(
    {
      drawingBufferWidth: 256,
      drawingBufferHeight: 240,
      getParameter: () => 4096,
      canvas: new EventTarget(),
      isContextLost: () => false,
      getShaderParameter: () => true,
      getProgramParameter: () => true,
      getUniformLocation: (_, name) => ({ name }),
    },
    { get: (t, k) => (k in t ? t[k] : /^[A-Z_0-9]+$/.test(k) ? k : () => ({})) },
  );
  stage.begin();
  drawNesTo(nes, stage);
  new StageGl(gl).draw(stage);
  ok(true);
}

console.log(`render2d nes: ${checks} checks`);
