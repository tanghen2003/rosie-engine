// The spike's test scene, built from procedural assets (no image files), so Node and
// browsers draw exactly the same thing.
//
// Per frame: a two-layer parallax tilemap (opaque far layer, cutout near layer), N sprites
// moving on closed-form paths (a pure function of the frame number, so any frame can be
// drawn on its own), and a HUD bar. The sprite mix is set by options:
//   plain   16x16 or 32x32, cutout edges, flips
//   alpha   ghosts at half alpha and glows with soft per-pixel alpha
//   turned  spinning, pulsing (rotation + scale), some tinted
import { Image2d, rgba } from './stage.mjs';

function lcg(seed) {
  let r = seed >>> 0;
  return (n) => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) % n;
}

// 256x512 sprite sheet: 64 cutout sprites of 16x16 (y 0-63), 32 of 32x32 (y 64-191) and
// 64 glows of 32x32 with soft per-pixel alpha (y 192-447).
function makeSprites() {
  const img = new Image2d(256, 512);
  const p = img.pixels;
  const rnd = lcg(99);
  const put = (x, y, c) => (p[y * 256 + x] = c);
  for (let i = 0; i < 64; i++) {
    const ox = (i % 16) * 16,
      oy = ((i / 16) | 0) * 16;
    const body = rgba(64 + rnd(192), 64 + rnd(192), 64 + rnd(192)),
      dark = rgba(20, 16, 40);
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const dx = x - 7.5,
          dy = y - 8.5,
          d = dx * dx + dy * dy * 1.3;
        if (d < 40) put(ox + x, oy + y, d > 30 ? dark : (x + y + i) % 7 === 0 ? rgba(255, 255, 255) : body);
      }
  }
  for (let i = 0; i < 32; i++) {
    const ox = (i % 8) * 32,
      oy = 64 + ((i / 8) | 0) * 32;
    const body = rgba(rnd(256), rnd(256), rnd(256));
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        const edge = Math.min(x, y, 31 - x, 31 - y);
        if (edge > 2 || (x + y) % 3 === 0) put(ox + x, oy + y, edge < 4 ? rgba(250, 240, 200) : body);
      }
  }
  for (let i = 0; i < 64; i++) {
    const ox = (i % 8) * 32,
      oy = 192 + ((i / 8) | 0) * 32;
    const r = 128 + rnd(128),
      g = 128 + rnd(128),
      b = 128 + rnd(128);
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        const d = (x - 15.5) * (x - 15.5) + (y - 15.5) * (y - 15.5);
        const a = Math.max(0, 255 - Math.floor(d * 1.1));
        if (a) put(ox + x, oy + y, rgba(r, g, b, a));
      }
  }
  return img;
}

// 16x16 tilesets of 64 tiles (8 per row): far (opaque) and near (cutout).
function makeTiles(opaque, seed) {
  const img = new Image2d(128, 128);
  const rnd = lcg(seed);
  for (let t = 0; t < 64; t++) {
    const ox = (t % 8) * 16,
      oy = ((t / 8) | 0) * 16;
    const a = rgba(rnd(96), rnd(96), 64 + rnd(128)),
      b = rgba(rnd(160), 64 + rnd(160), rnd(96));
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const v = (x * (t + 3) + y * (t + 7) + ((x ^ y) & t)) % 5;
        if (opaque) img.pixels[(oy + y) * 128 + ox + x] = v < 2 ? a : b;
        else if (y > 3 + (t % 6) && v) img.pixels[(oy + y) * 128 + ox + x] = v < 3 ? a : b;
      }
  }
  return { image: img, size: 16, columns: 8, opaque };
}

function makeMap(width, height, seed, density) {
  const rnd = lcg(seed);
  const tiles = new Uint16Array(width * height);
  for (let i = 0; i < tiles.length; i++) tiles[i] = rnd(100) < density ? 1 + rnd(64) : 0;
  return { width, height, tiles };
}

const SHEET = makeSprites();
const FAR = makeTiles(true, 7);
const NEAR = makeTiles(false, 11);
const FAR_MAP = makeMap(128, 64, 3, 100);
const NEAR_MAP = makeMap(128, 64, 5, 35);
const FRAMES16 = Array.from({ length: 64 }, (_, i) => SHEET.frame((i % 16) * 16, ((i / 16) | 0) * 16, 16, 16));
const FRAMES32 = Array.from({ length: 32 }, (_, i) => SHEET.frame((i % 8) * 32, 64 + ((i / 8) | 0) * 32, 32, 32));
const GLOWS = Array.from({ length: 64 }, (_, i) => SHEET.frame((i % 8) * 32, 192 + ((i / 8) | 0) * 32, 32, 32));

// A fixed table of sprite parameters, so frame f is a pure function of f.
const MAX_SPRITES = 8000;
const ACTORS = (() => {
  const rnd = lcg(2026);
  return Array.from({ length: MAX_SPRITES }, (_, i) => ({
    x: rnd(4096),
    y: rnd(4096),
    vx: rnd(7) - 3 || 1,
    vy: rnd(5) - 2,
    big: rnd(4) === 0,
    frame: rnd(64),
    roll: rnd(100),
    spin: (rnd(9) - 4) * 8 || 16,
    tint: rnd(3) === 0 ? rgba(255, 160 + rnd(96), 120 + rnd(136)) : undefined,
  }));
})();

const MIXES = {
  mixed: { alpha: 15, turned: 15 },
  plain: { alpha: 0, turned: 0 },
  turned: { alpha: 0, turned: 100 },
  alpha: { alpha: 100, turned: 0 },
};

function buildFrame(stage, f, { sprites = 500, mix = 'mixed' } = {}) {
  const { alpha, turned } = MIXES[mix];
  const W = stage.width,
    H = stage.height;
  stage.clear(rgba(10, 12, 30));
  stage.tilemap(FAR, FAR_MAP, { scrollX: f, scrollY: (f >> 2) % 64, layer: 0 });
  stage.tilemap(NEAR, NEAR_MAP, { scrollX: f * 2, scrollY: 0, layer: 1 });
  const spanX = W + 64,
    spanY = H + 64;
  for (let i = 0; i < sprites; i++) {
    const a = ACTORS[i];
    const x = ((((a.x + a.vx * f) % spanX) + spanX) % spanX) - 32,
      y = ((((a.y + a.vy * f + ((f + i) & 15)) % spanY) + spanY) % spanY) - 32;
    const anim = (a.frame + (f >> 3)) & 63;
    if (a.roll < turned) {
      const tri = (f * 3 + i * 17) % 128;
      const pulse = 128 + (tri < 64 ? tri : 127 - tri) * 2; // 1x .. 2x and back
      stage.image(a.big ? FRAMES32[anim & 31] : FRAMES16[anim], x, y, { angle: a.spin * f, scale: pulse, tint: a.tint, layer: 2 });
    } else if (a.roll < turned + alpha) {
      if (a.big) stage.image(GLOWS[anim], x, y, { layer: 3 });
      else stage.image(FRAMES16[anim], x, y, { alpha: 8, layer: 2 });
    } else {
      stage.image(a.big ? FRAMES32[anim & 31] : FRAMES16[anim], x, y, { flipX: a.vx < 0, layer: 2 });
    }
  }
  stage.rect(0, 0, W, 12, rgba(0, 0, 0), { layer: 9, alpha: 10 });
  for (let i = 0; i < 6; i++) stage.image(FRAMES16[(i * 5 + (f >> 4)) & 63], 4 + i * 18, -2, { layer: 9 });
}

// A 64-color palette (6 levels of red/green/blue ramps and greys), for the palette rule.
const PALETTE64 = (() => {
  const out = [];
  for (let i = 0; i < 64; i++) {
    const hue = i % 8,
      level = (i >> 3) + 1;
    const v = Math.min(255, level * 32);
    const r = hue & 1 ? v : hue === 0 ? v >> 1 : 0,
      g = hue & 2 ? v : hue === 0 ? v >> 1 : 0,
      b = hue & 4 ? v : hue === 0 ? v >> 1 : 0;
    out.push(rgba(r, g, b));
  }
  return out;
})();

export { buildFrame, MAX_SPRITES, PALETTE64, MIXES };
