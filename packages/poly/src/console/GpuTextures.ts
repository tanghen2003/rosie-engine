// The GPU's texture cache: a texture placed in VRAM, read back into the shape the span
// loops draw from (a texel a byte or a halfword, and a color table), so drawing from VRAM
// runs the same loops as drawing from a PolyTexture. An entry is decoded again once any
// VRAM block under its texels or its color table has been written since, so a new color
// table (color cycling) shows from the next primitive on.
import { PolyTexture } from '../PolyTypes.js';
import { VRAM_WIDTH } from '../VramLayout.js';
import { GpuVram } from './GpuVram.js';

type Place = NonNullable<PolyTexture['vram']>;
type Decoded = { at: number; texels: PolyTexture['texels']; clut: Uint16Array | null };

class GpuTextures {
  // By place: the texels and color table read at write count `at`.
  private readonly places = new WeakMap<Place, Decoded>();
  // By texture: the texture as drawn, while its place's arrays are the same.
  private readonly drawn = new WeakMap<PolyTexture, PolyTexture>();
  // Called before reading VRAM, so a picture being drawn is in VRAM first.
  sync: (x: number, y: number, w: number, h: number) => void = () => {};

  constructor(private readonly vram: GpuVram) {}

  // The texture to draw for `tex`: its texels and colors as VRAM holds them now. A texture
  // with no VRAM place draws as it is.
  texture(tex: PolyTexture): PolyTexture {
    const v = tex.vram;
    if (!v) return tex;
    const d = this.decoded(tex, v);
    const clut = d.clut ?? tex.clut;
    const t = this.drawn.get(tex);
    if (t && t.texels === d.texels && t.clut === clut) return t;
    const out = { ...tex, texels: d.texels, clut };
    this.drawn.set(tex, out);
    return out;
  }

  private decoded(tex: PolyTexture, v: Place): Decoded {
    const depth = tex.depth ?? 4,
      per = depth === 4 ? 4 : depth === 8 ? 2 : 1,
      rowTexels = 1 << tex.shift,
      rows = Math.ceil(tex.texels.length / rowTexels),
      w = Math.ceil(rowTexels / per),
      n = depth === 4 ? 16 : 256;
    this.sync(v.x, v.y, w, rows);
    if (depth !== 15) this.sync(v.clutX, v.clutY, n, 1);
    let d = this.places.get(v);
    const texelsOk = d && this.vram.unchanged(v.x, v.y, w, rows, d.at),
      clutOk = depth === 15 || (d && this.vram.unchanged(v.clutX, v.clutY, n, 1, d.at));
    if (d && texelsOk && clutOk) return d;
    const at = this.vram.writes;
    const texels = texelsOk ? d!.texels : this.readTexels(v, depth, rowTexels, rows);
    const clut = depth === 15 ? null : clutOk ? d!.clut : this.vram.read(v.clutX, v.clutY, n, 1);
    d = { at, texels, clut };
    this.places.set(v, d);
    return d;
  }

  // The texels of a w-texel-wide, `rows`-high texture at (x, y), unpacked.
  private readTexels(v: Place, depth: number, rowTexels: number, rows: number) {
    const u = this.vram.units,
      n = rowTexels * rows;
    if (depth === 15) {
      const out = new Uint16Array(n);
      for (let y = 0; y < rows; y++)
        out.set(
          u.subarray((v.y + y) * VRAM_WIDTH + v.x, (v.y + y) * VRAM_WIDTH + v.x + rowTexels),
          y * rowTexels,
        );
      return out;
    }
    const out = new Uint8Array(n),
      per = depth === 4 ? 4 : 2,
      bits = 16 / per,
      mask = (1 << bits) - 1;
    for (let y = 0; y < rows; y++) {
      const row = (v.y + y) * VRAM_WIDTH + v.x;
      for (let x = 0; x < rowTexels; x++)
        out[y * rowTexels + x] = (u[row + Math.trunc(x / per)]! >> ((x % per) * bits)) & mask;
    }
    return out;
  }
}

export { GpuTextures };
