// Cuts up a texture that a model maps by coordinates into one whole texture per face, for a
// QuadMesh. Meant for build time (scripts/quad-textures.mjs), or once when a game loads.
// - A face's texture is as large as the part it covers: the longer of its top and bottom
//   edges across, widened to a multiple of 8, and the longer of its sides down.
// - Texels are taken by the same bilinear stretch that will draw them back.
// - Faces that come out the same share one texture. With 15 colors or fewer in all, every
//   texture is 4 bits deep with one shared table; otherwise each texel is a color.
import { Geometry, PolyTexture } from '@rosie-engine/poly';
import { isqrt } from '@rosie-engine/core';
import { QuadTexture } from './QuadTypes.js';
import { QuadVram } from './QuadVram.js';

type BakedTextures = {
  // One per face of the geometry; null for a face without coordinates.
  textures: (QuadTexture | null)[];
  // How many different ones there are, and the memory they take, table included.
  count: number;
  bytes: number;
};
type Cut = { w: number; h: number; texels: Uint16Array };

const MAX_WIDTH = 504,
  MAX_HEIGHT = 255;

function bakeTextures(geometry: Geometry, map: PolyTexture): BakedTextures {
  const cuts = new Map<string, Cut>();
  const keys = geometry.faces.map((f) => {
    if (!f.uv) return null;
    const cut = cutFace(f.uv, map),
      key = `${cut.w},${cut.h},${cut.texels.join()}`;
    if (!cuts.has(key)) cuts.set(key, cut);
    return key;
  });
  const made = new Map<string, QuadTexture>();
  const table = sharedTable([...cuts.values()]);
  for (const [key, cut] of cuts) made.set(key, table ? withTable(cut, table) : cut);
  const vram = new QuadVram();
  for (const t of made.values()) vram.load(t);
  return {
    textures: keys.map((k) => (k === null ? null : made.get(k)!)),
    count: made.size,
    bytes: vram.used,
  };
}

// One face's part of the map, uv being u, v for each of three or four corners.
function cutFace(uv: readonly number[], map: PolyTexture): Cut {
  const n = uv.length / 2;
  if (n !== 3 && n !== 4) throw new RangeError(`${uv.length} coordinates for a face`);
  const at = [0, 1, 2, n - 1].map((i) => [uv[i * 2]!, uv[i * 2 + 1]!] as const);
  const length = (i: number, j: number) => {
    const u = at[j]![0] - at[i]![0],
      v = at[j]![1] - at[i]![1];
    return isqrt(u * u + v * v);
  };
  const across = Math.max(length(0, 1), length(3, 2)),
    down = Math.max(length(1, 2), length(0, 3));
  const w = Math.min(MAX_WIDTH, Math.max(8, Math.ceil(across / 8) * 8)),
    h = Math.min(MAX_HEIGHT, Math.max(1, down));
  const texels = new Uint16Array(w * h);
  // The middle of texel (x, y), in half texels of the new texture.
  const mix = (k: 0 | 1, x: number, y: number) => {
    const s = 2 * x + 1,
      t = 2 * y + 1,
      s1 = 2 * w - s,
      t1 = 2 * h - t;
    const sum = (at[0]![k] * s1 + at[1]![k] * s) * t1 + (at[3]![k] * s1 + at[2]![k] * s) * t;
    return Math.floor(sum / (4 * w * h));
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) texels[y * w + x] = colorAt(map, mix(0, x, y), mix(1, x, y));
  return { w, h, texels };
}

// The map's texel at (u, v), repeating as poly repeats it, as a word of a quad texture.
function colorAt(map: PolyTexture, u: number, v: number): number {
  const x = (map.ox ?? 0) + (u & (map.w - 1)),
    y = (map.oy ?? 0) + (v & (map.h - 1));
  const c = map.clut[map.texels[(y << map.shift) + x]!]!;
  return c ? c | 0x8000 : 0;
}

// The colors of all the cuts as a table, in the order they come, or null with too many.
function sharedTable(cuts: readonly Cut[]): Uint16Array | null {
  const colors = new Set<number>();
  for (const { texels } of cuts)
    for (const c of texels) {
      if (c) colors.add(c);
      if (colors.size > 15) return null;
    }
  const table = new Uint16Array(16);
  table.set([...colors], 1);
  return table;
}

function withTable({ w, h, texels }: Cut, table: Uint16Array): QuadTexture {
  return { w, h, texels: Uint8Array.from(texels, (c) => (c ? table.indexOf(c) : 0)), table };
}

export { bakeTextures, BakedTextures };
