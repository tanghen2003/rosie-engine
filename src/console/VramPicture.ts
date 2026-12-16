// A debug view of the GPU's video memory: all 1024 x 512 units as an RGBA picture. Units
// are drawn as 15-bit colors, except inside the 4 and 8-bit textures of `areas` (from
// VramLayout), where each texel's color index shows as a gray level (a unit holds four
// or two of them, so those textures look squeezed, as in the memory itself).
import { PolyTexture } from '../PolyTypes.js';
import { VRAM_HEIGHT, VRAM_WIDTH, VramArea } from '../VramLayout.js';
import { GpuVram } from './GpuVram.js';

function vramPicture(vram: GpuVram, areas: readonly VramArea[] = []): Uint8ClampedArray {
  const out = new Uint8ClampedArray(VRAM_WIDTH * VRAM_HEIGHT * 4),
    u = vram.units;
  for (let i = 0; i < u.length; i++) {
    const c = u[i]!,
      r = c & 31,
      g = (c >> 5) & 31,
      b = (c >> 10) & 31;
    out[i * 4] = (r << 3) | (r >> 2);
    out[i * 4 + 1] = (g << 3) | (g >> 2);
    out[i * 4 + 2] = (b << 3) | (b >> 2);
    out[i * 4 + 3] = 255;
  }
  for (const a of areas) {
    const depth = a.kind === 'texture' ? ((a.source as PolyTexture).depth ?? 4) : 15;
    if (depth === 15) continue;
    for (let y = a.y; y < a.y + a.h; y++)
      for (let x = a.x; x < a.x + a.w; x++) {
        // The unit's first index, spread over the gray levels.
        const c = u[y * VRAM_WIDTH + x]!,
          level = depth === 4 ? (c & 15) * 17 : c & 255,
          o = (y * VRAM_WIDTH + x) * 4;
        out[o] = out[o + 1] = out[o + 2] = level;
      }
  }
  return out;
}

export { vramPicture };
