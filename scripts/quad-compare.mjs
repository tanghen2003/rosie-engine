// Draws the same corners with poly (two affine triangles, left) and quad (a whole texture
// drawn forward, right), one kind of shape per row, as docs/media/quad-compare.png.
//
//   npx tsc -b && node scripts/quad-compare.mjs [out.png]
import fs from 'node:fs';
import { Framebuffer15, directTexture, quad2d, semiTexture } from '@rosie-engine/poly';
import { SpriteBuffer, quad, quadColor } from '@rosie-engine/quad';
import { encodePng } from './media/encode.mjs';

const W = 128,
  H = 112,
  ZOOM = 3;
const P = (x, y) => ({ x, y });
// Squares with a frame and one diagonal, so that stretching shows.
const texels = Uint16Array.from({ length: 1024 }, (_, i) => {
  const x = i & 31,
    y = i >> 5;
  if (x === 0 || y === 0 || x === 31 || y === 31) return quadColor(248, 240, 200);
  if (Math.abs(x - y) < 2) return quadColor(240, 96, 64);
  return ((x >> 2) + (y >> 2)) & 1 ? quadColor(48, 96, 168) : quadColor(168, 208, 232);
});
const tex = { w: 32, h: 32, texels };
const polyTex = directTexture(
  32,
  32,
  texels.map((c) => c & 0x7fff),
);
const rows = [
  { corners: [P(44, 10), P(84, 10), P(122, 100), P(6, 100)] },
  { corners: [P(12, 30), P(112, 8), P(88, 100), P(40, 76)] },
  { corners: [P(40, 8), P(118, 34), P(90, 104), P(10, 76)], blend: true },
];

const width = W * 2 * ZOOM,
  height = H * rows.length * ZOOM;
const out = new Uint8ClampedArray(width * height * 4).fill(255);

// Copies a W x H RGBA picture to column cx, row cy of the sheet, enlarged.
function put(rgba, cx, cy) {
  for (let y = 0; y < H * ZOOM; y++)
    for (let x = 0; x < W * ZOOM; x++) {
      const from = (Math.floor(y / ZOOM) * W + Math.floor(x / ZOOM)) * 4,
        to = ((cy * H * ZOOM + y) * width + cx * W * ZOOM + x) * 4;
      for (let k = 0; k < 3; k++) out[to + k] = rgba[from + k];
    }
}

rows.forEach(({ corners, blend }, row) => {
  const left = new Framebuffer15(W, H),
    right = new SpriteBuffer(W, H);
  const ground = quadColor(24, 32, 40);
  left.clear(ground & 0x7fff);
  right.pixels.fill(ground);
  const uv = [P(0, 0), P(32, 0), P(32, 32), P(0, 32)];
  const full = { r: 128, g: 128, b: 128, fr: 0, fg: 0, fb: 0 };
  quad2d(
    left,
    corners.map((p, i) => ({ ...p, ...full, u: uv[i].x, v: uv[i].y })),
    'texture',
    blend ? semiTexture(polyTex) : polyTex,
    blend ? 'blend' : undefined,
  );
  quad(right, tex, corners, { calc: blend ? 'blend' : 'replace' });
  put(left.toRgba(), 0, row);
  put(right.toRgba(), 1, row);
});

const file = process.argv[2] ?? 'docs/media/quad-compare.png';
fs.writeFileSync(file, encodePng({ rgba: out, w: width, h: height }));
console.log(`${file}: ${width}x${height}`);
