// Phase 0 spike scene: a field of rotating textured cubes over a gouraud ground grid,
// 320x240, all from integer maths. renderFrame(fb, frame, options) draws frame `frame`;
// the same frame number gives the same pixels on any machine.
import { rotation, mul, rotTransPers, normalClip } from './gte.mjs';
import { triangle, OrderingTable } from './raster.mjs';

const W = 320,
  H = 240;
const rgb15 = (r, g, b) => (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10);

// A 64x64 4bpp-style texture (an original crate pattern), made procedurally.
function makeTexture() {
  const w = 64,
    h = 64,
    texels = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const border = x < 4 || y < 4 || x >= 60 || y >= 60;
      const diag = Math.abs(x - y) < 4 || Math.abs(x + y - 63) < 4;
      const plank = (y >> 3) & 1;
      texels[y * w + x] = border ? 1 : diag ? 2 : 3 + plank + ((x * 7 + y * 13) % 5 === 0 ? 2 : 0);
    }
  const clut = new Uint16Array(16);
  [
    [0, 0, 0],
    [96, 56, 24],
    [168, 112, 48],
    [200, 144, 80],
    [184, 128, 64],
    [152, 96, 40],
    [136, 88, 40],
  ].forEach(([r, g, b], i) => (clut[i] = rgb15(r, g, b)));
  return { w, h, texels, clut };
}
const TEXTURE = makeTexture();

// Cube of half size s: 8 vertices, 12 triangles (counter-clockwise from outside) with UVs.
const S = 40;
const CUBE_VERTS = [-S, -S, -S, S, -S, -S, S, S, -S, -S, S, -S, -S, -S, S, S, -S, S, S, S, S, -S, S, S];
const QUADS = [
  [0, 1, 2, 3, 255],
  [5, 4, 7, 6, 200],
  [4, 0, 3, 7, 160],
  [1, 5, 6, 2, 220],
  [4, 5, 1, 0, 120],
  [3, 2, 6, 7, 240],
];
const CUBE_TRIS = QUADS.flatMap(([a, b, c, d, light]) => [
  [a, b, c, 0, 0, 63, 0, 63, 63, light],
  [a, c, d, 0, 0, 63, 63, 0, 63, light],
]);

// Ground: an N x N grid of quads at y = +GROUND, gouraud colored.
const GRID = 12,
  CELL = 64,
  GROUND = 60;
const groundVerts = [];
for (let z = 0; z <= GRID; z++)
  for (let x = 0; x <= GRID; x++)
    groundVerts.push((x - GRID / 2) * CELL, GROUND, (z - GRID / 2) * CELL);
const groundColor = (x, z) => {
  const k = (x * 5 + z * 3) % 7;
  return [40 + k * 10, 110 + ((x + z) & 1) * 40, 50 + k * 6];
};

const scratch = new Array(64 * 3);
const groundOut = new Array(groundVerts.length);
const vertex = (p, i, extra) => ({ x: p[i * 3], y: p[i * 3 + 1], ...extra });

// `cubes` cubes in a ring (the benchmark raises it); returns triangles submitted.
function renderFrame(fb, frame, { cubes = 3, ot = new OrderingTable(256, 3) } = {}) {
  fb.clear(rgb15(24, 32, 64));
  ot.clear();
  const orbit = frame * 6;
  // Yaw around the scene first, then pitch down a little.
  const cam = mul(rotation(200, 0, 0), rotation(0, orbit, 0));
  const camT = [0, 0, 420];
  let submitted = 0;
  // Ground.
  rotTransPers(cam, camT, groundVerts, 220, W >> 1, H >> 1, 32, groundOut);
  for (let z = 0; z < GRID; z++)
    for (let x = 0; x < GRID; x++) {
      const i = z * (GRID + 1) + x,
        q = [i, i + 1, i + GRID + 2, i + GRID + 1];
      if (q.some((k) => groundOut[k * 3 + 2] < 0)) continue; // near-plane: cull
      for (const [a, b, c] of [
        [q[0], q[1], q[2]],
        [q[0], q[2], q[3]],
      ]) {
        const za = Math.max(groundOut[a * 3 + 2], groundOut[b * 3 + 2], groundOut[c * 3 + 2]);
        const col = (k) => {
          const [r, g, bl] = groundColor(k % (GRID + 1), Math.floor(k / (GRID + 1)));
          return { r, g, b: bl };
        };
        ot.add(za + 64, ['gouraud', vertex(groundOut, a, col(a)), vertex(groundOut, b, col(b)), vertex(groundOut, c, col(c))]);
        submitted++;
      }
    }
  // Cubes.
  for (let n = 0; n < cubes; n++) {
    const ring = Math.trunc((n * 4096) / cubes);
    const m = rotation(frame * 9 + n * 300, frame * 13 + n * 500, frame * 5);
    // Place on a ring, then into camera space.
    const radius = 90 + (n % 5) * 30;
    const world = [
      Math.trunc((radius * (rotation(0, ring, 0)[2])) / 4096),
      -10 - (n % 3) * 30,
      Math.trunc((radius * (rotation(0, ring, 0)[8])) / 4096),
    ];
    const local = [];
    for (let i = 0; i < CUBE_VERTS.length; i += 3) {
      const x = CUBE_VERTS[i] / 2 + 0,
        y = CUBE_VERTS[i + 1] / 2,
        z = CUBE_VERTS[i + 2] / 2;
      local.push(
        ((m[0] * x + m[1] * y + m[2] * z) >> 12) + world[0],
        ((m[3] * x + m[4] * y + m[5] * z) >> 12) + world[1],
        ((m[6] * x + m[7] * y + m[8] * z) >> 12) + world[2],
      );
    }
    rotTransPers(cam, camT, local, 220, W >> 1, H >> 1, 32, scratch);
    for (const [a, b, c, u0, v0, u1, v1, u2, v2, light] of CUBE_TRIS) {
      if (scratch[a * 3 + 2] < 0 || scratch[b * 3 + 2] < 0 || scratch[c * 3 + 2] < 0) continue;
      const area = normalClip(
        scratch[a * 3], scratch[a * 3 + 1], scratch[b * 3], scratch[b * 3 + 1], scratch[c * 3], scratch[c * 3 + 1],
      );
      if (area >= 0) continue; // back face
      const z = (scratch[a * 3 + 2] + scratch[b * 3 + 2] + scratch[c * 3 + 2]) / 3 | 0;
      const shade = { r: light >> 1, g: light >> 1, b: light >> 1 };
      ot.add(z, [
        'texture-shaded',
        vertex(scratch, a, { u: u0, v: v0, ...shade }),
        vertex(scratch, b, { u: u1, v: v1, ...shade }),
        vertex(scratch, c, { u: u2, v: v2, ...shade }),
      ]);
      submitted++;
    }
  }
  ot.draw(([mode, a, b, c]) => triangle(fb, mode, a, b, c, TEXTURE));
  return submitted;
}

export { W, H, renderFrame, TEXTURE };
