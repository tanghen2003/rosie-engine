// The same Stage frames drawn by the software renderer and by StageGl, compared pixel by
// pixel; then a timing run at 1280x720. Results also go to window.__results.
import {
  BitmapFont,
  IndexedImage,
  paletteLines,
  Palette,
  tileAttr,
  Image2d,
  Stage,
  StageGl,
  rgba,
  tileMap,
  tileset,
} from '@rosie-engine/render2d';
import { NesConsole } from '@rosie-engine/nes';
import { NES_COLORS, STYLE_NES } from '@rosie-engine/nes/render2d';
import { STYLE_SNES } from '@rosie-engine/snes/render2d';

// A virtual NES with a checkered background, for stage.output().
const nes = new NesConsole(NES_COLORS.map((c) => [c & 255, (c >>> 8) & 255, (c >>> 16) & 255]));
nes.ppu.write(0x3f00, [0x0f, 0x2a, 0x16, 0x30]);
nes.ppu.chr.fill(0xff, 16, 24); // tile 1: colour 1
nes.ppu.chr.fill(0xff, 32, 48); // tile 2: colour 3
for (let i = 0; i < 960; i++) nes.ppu.write(0x2000 + i, ((i >> 5) + i) % 3);

// Indexed art: a 16x16 sprite sheet of two tiles and a palette of four runs of four.
const pal = new Palette([
  0,
  rgba(240, 80, 40),
  rgba(250, 200, 60),
  rgba(255, 255, 255),
  0,
  rgba(40, 120, 240),
  rgba(80, 220, 250),
  rgba(20, 30, 60),
  0,
  rgba(60, 200, 90),
  rgba(20, 90, 40),
  rgba(250, 250, 180),
  0,
  rgba(200, 60, 200, 160),
  rgba(120, 40, 160),
  rgba(255, 200, 255),
]);
const sheet = new IndexedImage(16, 8, undefined, { palette: pal });
for (let y = 0; y < 8; y++)
  for (let x = 0; x < 16; x++)
    sheet.set(x, y, x < 8 ? (x + y) % 4 : x - 8 + y > 6 ? 0 : 1 + (x % 3));
const imap = tileMap(32, 16);
for (let i = 0; i < imap.tiles.length; i++) {
  imap.tiles[i] = 1 + ((i >> 2) & 1);
  imap.attrs[i] = tileAttr({
    palette: i % 4,
    flipX: !!(i & 1),
    flipY: !!(i & 8),
    front: i % 7 === 0,
  });
}

// ---- assets, made in code ----
const ball = new Image2d(24, 24);
for (let y = 0; y < 24; y++)
  for (let x = 0; x < 24; x++) {
    const d = (x - 12) ** 2 + (y - 12) ** 2;
    if (d < 140) ball.set(x, y, rgba(255 - d, 120 + x * 4, 40 + y * 5, d > 110 ? 128 : 255));
  }
const arrow = new Image2d(16, 8);
for (let y = 0; y < 8; y++)
  for (let x = 0; x < 16; x++)
    if (x < 10 ? Math.abs(y - 4) < 2 : Math.abs(y - 4) <= 15 - x)
      arrow.set(x, y, rgba(250, 220, 60));
const tilesImg = new Image2d(32, 8);
for (let y = 0; y < 8; y++)
  for (let x = 0; x < 32; x++)
    tilesImg.set(
      x,
      y,
      [
        rgba(60, 140, 60),
        rgba(120, 80, 40),
        (x + y) & 1 ? rgba(90, 90, 120) : 0,
        rgba(200, 60, 60, 160),
      ][x >> 3],
    );
const ts = tileset(tilesImg, 8);
const map = tileMap(40, 20);
for (let i = 0; i < map.tiles.length; i++) map.tiles[i] = (i * 7 + (i >> 3)) % 6;
const fontImg = new Image2d(24, 8);
for (let i = 0; i < 4; i++)
  for (let y = 1; y < 7; y++)
    for (let x = 0; x < 5; x++) if ((x + y + i) % 3) fontImg.set(i * 6 + x, y, rgba(255, 255, 255));
const font = new BitmapFont(fontImg, { width: 6, height: 8, chars: 'ABCD' });
const bar = new Image2d(8, 2, new Uint32Array(16).fill(rgba(255, 255, 255)));

const SCENES = {
  'images, flips, tint, alpha': (s) => {
    s.begin(rgba(20, 24, 40));
    for (let i = 0; i < 8; i++)
      s.image(ball.frame(), 10 + i * 30, 10, {
        flipX: i & 1,
        flipY: i & 2,
        tint: i & 4 ? rgba(255, 128, 64) : undefined,
        alpha: 16 - i,
      });
    s.image(arrow.frame(), 20, 60);
    s.image(arrow.frame(), 60, 60, { flipX: true });
    s.text(font, 'ABCD\nDCBA', 100, 60, { tint: rgba(120, 200, 255) });
  },
  'rects, lines, clip, layers': (s) => {
    s.begin(rgba(0, 0, 0));
    s.rect(10, 10, 100, 60, rgba(200, 40, 40));
    s.rect(50, 30, 100, 60, rgba(40, 200, 40), { alpha: 8 });
    s.line(0, 0, 255, 120, rgba(255, 255, 255));
    s.line(200, 5, 120, 110, rgba(255, 255, 0), { alpha: 10 });
    s.clip(160, 20, 60, 60);
    s.rect(0, 0, 256, 128, rgba(60, 60, 220), { layer: -1 });
    s.image(ball.frame(), 150, 30);
    s.clip();
    s.rect(230, 100, 20, 20, rgba(255, 0, 255), { layer: 5 });
  },
  'tilemaps: scroll, wrap, parallax': (s) => {
    s.begin(rgba(10, 10, 30));
    s.view(37, -13);
    s.tilemap(ts, map, { parallax: 128, wrap: 'x' });
    s.tilemap(ts, map, { scrollX: 5, scrollY: 40, wrap: false, layer: 1 });
    s.view();
    s.clip(0, 100, 256, 28);
    s.tilemap(ts, map, { scrollX: -300, scrollY: 999, layer: 2 });
  },
  'rotation and scale': (s) => {
    s.begin(rgba(30, 30, 30));
    for (let i = 0; i < 6; i++)
      s.image(ball.frame(), 10 + i * 40, 20, { angle: i * 300, scale: 200 + i * 60 });
    s.image(arrow.frame(), 40, 90, { angle: 1024 });
    s.image(arrow.frame(), 120, 90, { angle: 512, scale: 512, flipY: true });
  },
  'indexed art: palettes, flips, front cells': (s) => {
    s.begin(rgba(10, 10, 20));
    s.tilemap(tileset(sheet, 8), imap, { paletteSize: 4, frontLayer: 3, scrollX: 5 });
    for (let i = 0; i < 12; i++)
      s.image(sheet.frame(0, 0, 8, 8), 10 + i * 20, 40 + (i % 3) * 10, {
        layer: 1,
        paletteOffset: (i % 4) * 4,
        flipX: !!(i & 1),
        angle: i > 8 ? i * 200 : 0,
      });
    s.image(sheet.frame(8, 0, 8, 8), 200, 90, { layer: 2, scale: 768 });
  },
  'per line: scroll and background': (s) => {
    s.begin();
    s.lineBackground(Array.from({ length: 128 }, (_, y) => rgba(10 + y, 20, 120 - (y >> 1))));
    s.tilemap(ts, map, {
      wrap: 'x',
      scrollY: -40,
      lineScrollX: Array.from({ length: 128 }, (_, y) =>
        y < 60 ? 0 : Math.round(8 * Math.sin(y / 4)),
      ),
      lineScrollY: Array.from({ length: 128 }, (_, y) => (y < 100 ? 0 : -(y - 100) >> 1)),
    });
  },
  'per line: palette changes (drawn in software)': (s) => {
    s.begin(rgba(0, 0, 0));
    s.tilemap(tileset(sheet, 8), imap, {
      layer: 1,
      paletteSize: 4,
      wrap: false,
      scrollX: -140,
      paletteLines: paletteLines([
        { line: 30, index: 1, color: rgba(255, 255, 255) },
        { line: 50, index: 5, color: rgba(255, 0, 0) },
      ]),
    });
  },
  'affine: turned map, outside tile': (s) => {
    s.begin(rgba(0, 0, 0));
    s.tilemap(ts, map, {
      scrollX: 20,
      scrollY: 10,
      affine: {
        a: 181,
        b: -120,
        c: 140,
        d: 200,
        centerX: 100,
        centerY: 60,
        outside: 2,
        flipX: true,
      },
    });
  },
  'affine: perspective floor': (s) => {
    s.begin(rgba(30, 40, 90));
    s.tilemap(tileset(sheet, 8), imap, {
      paletteSize: 4,
      scrollY: 40,
      affine: { a: 256, b: 0, c: 0, d: 256, centerX: 128, centerY: 200, outside: 'clear' },
      affineLines: Array.from({ length: 128 }, (_, y) => {
        const k = y < 30 ? 2048 : Math.round((256 * 40) / (y - 20));
        return [k, Math.round(k / 4), -Math.round(k / 6), k];
      }),
    });
  },
  'a virtual NES inside a Stage': (s) => {
    s.begin(rgba(30, 20, 50));
    s.output(nes, 16, 16);
    s.output(nes, 300, 40, { scale: 128 });
    s.output(nes, 300, 160, { scale: 128, alpha: 8, angle: 300 });
    s.rect(0, 120, 512, 6, rgba(255, 200, 0), { layer: 1 });
    s.image(ball.frame(), 100, 100, { layer: 2 });
  },
  'STYLE_NES: palette, sprites per line': (s) => {
    s.begin(rgba(0, 0, 0));
    for (let i = 0; i < 12; i++) s.image(bar.frame(), 8 + i * 18, 50 + (i % 3));
    for (let y = 0; y < 40; y++) s.rect(0, 120 + y * 2, 256, 2, rgba(y * 6, 100, 255 - y * 6));
    s.image(ball.frame(), 100, 10);
  },
  'STYLE_SNES: bgr555': (s) => {
    s.begin(rgba(0, 0, 0));
    for (let y = 0; y < 224; y++) s.rect(0, y, 256, 1, rgba(y, 255 - y, (y * 3) & 255));
    s.image(ball.frame(), 100, 80, { alpha: 8 });
  },
};
const SIZES = {
  'a virtual NES inside a Stage': [512, 272, undefined],
  'STYLE_NES: palette, sprites per line': [256, 240, STYLE_NES],
  'STYLE_SNES: bgr555': [256, 224, STYLE_SNES],
};

function compare(a, b) {
  let same = 0,
    near = 0,
    worst = 0;
  for (let i = 0; i < a.length; i += 4) {
    const d = Math.max(
      Math.abs(a[i] - b[i]),
      Math.abs(a[i + 1] - b[i + 1]),
      Math.abs(a[i + 2] - b[i + 2]),
    );
    if (d === 0) same++;
    else if (d <= 2) near++;
    worst = Math.max(worst, d);
  }
  const n = a.length / 4;
  return { pixels: n, same, near, other: n - same - near, worst };
}

const out = document.getElementById('out');
const results = { scenes: [], timing: null, error: null };
window.__results = results;
const put = (canvas, bytes, w, h) => {
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bytes), w, h), 0, 0);
};
try {
  for (const [name, draw] of Object.entries(SCENES)) {
    const [w, h, style] = SIZES[name] ?? [256, 128, undefined];
    const soft = new Stage(w, h, style);
    draw(soft);
    const sw = soft.render().slice();
    const glCanvas = document.createElement('canvas');
    glCanvas.width = w;
    glCanvas.height = h;
    const gl = StageGl.create(glCanvas);
    if (!gl) throw new Error('no WebGL2 in this browser');
    const hard = new Stage(w, h, style);
    draw(hard);
    gl.draw(hard);
    const gw = gl.readPixels();
    const r = { name, ...compare(sw, gw) };
    results.scenes.push(r);
    const diff = new Uint8Array(sw.length);
    for (let i = 0; i < sw.length; i += 4) {
      const d = Math.max(
        Math.abs(sw[i] - gw[i]),
        Math.abs(sw[i + 1] - gw[i + 1]),
        Math.abs(sw[i + 2] - gw[i + 2]),
      );
      diff[i] = d ? 255 : 0;
      diff[i + 1] = d && d <= 2 ? 200 : 0;
      diff[i + 3] = 255;
    }
    const row = document.createElement('section');
    row.innerHTML = `<h2>${name}</h2><p>${((100 * r.same) / r.pixels).toFixed(2)}% identical · ${r.near} within 2 · ${r.other} further · largest difference ${r.worst}</p><div class="trio"><figure><canvas></canvas><figcaption>software</figcaption></figure><figure><canvas></canvas><figcaption>WebGL</figcaption></figure><figure><canvas></canvas><figcaption>differences (red; yellow = within 2)</figcaption></figure></div>`;
    const [c1, c2, c3] = row.querySelectorAll('canvas');
    put(c1, sw, w, h);
    put(c2, gw, w, h);
    put(c3, diff, w, h);
    out.appendChild(row);
  }
  // Timing: 1280x720, many turning, scaled, half-transparent sprites over a tilemap.
  const N = Number(new URLSearchParams(location.search).get('sprites') ?? 4000);
  const scene = (s, f) => {
    s.begin(rgba(10, 12, 30));
    s.tilemap(ts, map, { scrollX: f, scrollY: f >> 1 });
    for (let i = 0; i < N; i++)
      s.image(ball.frame(), ((i * 37 + f * 3) % 1280) - 12, ((i * 53 + f) % 720) - 12, {
        angle: (i * 40 + f * 16) & 4095,
        scale: 256 + (i % 5) * 32,
        alpha: 8 + (i % 9),
      });
  };
  const time = (fn) => {
    const t = [];
    for (let f = 0; f < 40; f++) {
      const t0 = performance.now();
      fn(f);
      t.push(performance.now() - t0);
    }
    t.sort((a, b) => a - b);
    return +t[20].toFixed(2);
  };
  const big = new Stage(1280, 720);
  const soft = time((f) => {
    scene(big, f);
    big.render();
  });
  const canvas = document.getElementById('big');
  canvas.width = 1280;
  canvas.height = 720;
  const gl = StageGl.create(canvas);
  const pixel = new Uint8Array(4);
  const hard = time((f) => {
    scene(big, f);
    gl.draw(big);
    gl.gl.readPixels(0, 0, 1, 1, gl.gl.RGBA, gl.gl.UNSIGNED_BYTE, pixel); // wait for the GPU
  });
  results.timing = { sprites: N, softwareMs: soft, webglMs: hard };
  document.getElementById('timing').textContent =
    `1280x720, ${N} turning, scaled, half-transparent sprites over a tilemap (median of 40 frames, including building the draw list): software ${soft} ms, WebGL ${hard} ms.`;
} catch (e) {
  results.error = String(e && e.stack ? e.stack : e);
  out.textContent = results.error;
}
