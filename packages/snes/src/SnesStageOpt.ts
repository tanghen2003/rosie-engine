// Offset-per-tile modes (2 and 4) for the render2d translation: per-line planes.
//
// A render2d tilemap has one scroll per row, not one per 8-pixel column, so rows in mode 2
// or 4 are drawn the renderer's way: drawBgLine (offset-per-tile and mosaic included) for
// each such line, its pixels copied into IndexedImages the size of the picture, one per
// BG, tile priority and (for direct color on mode 4's 8bpp BG1) palette-bit value.
// SnesStage draws them as images at the layers' depths, so the pixels are the renderer's.
import { IndexedImage, Palette } from '@rosie-engine/render2d';
import { VirtualSnesPpu } from './VirtualSnesPpu.js';
import { newBgLineBuffers, drawBgLine } from './SnesBgLine.js';
import { layerBpp, lineRegs, applyHdma } from './SnesLineRegs.js';

// One plane: BG `layer` (0, 1), tile priority `prio` (0, 1), direct-color palette bits
// `part` (0..7) or -1 for CGRAM colors.
type OptPlane = { layer: number; prio: number; part: number; image: IndexedImage };

class SnesStageOpt {
  private readonly bufs = newBgLineBuffers();
  private readonly cgram = new Uint16Array(256);
  private readonly planes = new Map<number, OptPlane>();
  private w = 0;
  private h = 0;

  // Fills the planes from every line whose BG mode (after HDMA) is 2 or 4, and gives the
  // planes that have pixels.
  fill(ppu: VirtualSnesPpu, palette: Palette): OptPlane[] {
    if (ppu.width !== this.w || ppu.height !== this.h) {
      this.planes.clear();
      this.w = ppu.width;
      this.h = ppu.height;
    } else for (const p of this.planes.values()) p.image.indices.fill(0);
    const used = new Set<OptPlane>();
    const regs = lineRegs(ppu);
    this.cgram.set(ppu.cgram);
    const mosaic = Math.max(1, Math.min(16, Math.trunc(ppu.mosaicSize)));
    for (let y = 0; y < this.h; y++) {
      applyHdma(ppu, y, regs, this.cgram);
      if (regs.mode !== 2 && regs.mode !== 4) continue;
      const bpp = layerBpp(regs.mode, false);
      drawBgLine(ppu, y, 3, bpp, mosaic, regs, this.w, this.bufs);
      const direct = ppu.directColor && bpp[0] === 8;
      for (let l = 0; l < 2; l++) this.copyLine(l, y, direct && l === 0, palette, used);
    }
    return [...used];
  }

  // Copies line y of BG l from the line buffers into its planes. The plane is looked up
  // once per span of pixels with the same priority (and direct-color part), not per pixel.
  private copyLine(
    l: number,
    y: number,
    direct: boolean,
    palette: Palette,
    used: Set<OptPlane>,
  ): void {
    const ix = this.bufs.index[l]!,
      pr = this.bufs.prio[l]!,
      pal = this.bufs.pal,
      W = this.w,
      row = y * W;
    let key = -1,
      out: Uint8Array | null = null;
    for (let x = 0; x < W; x++) {
      const c = ix[x]!;
      if (!c) continue;
      const part = direct ? pal[x]! : -1,
        k = pr[x]! * 16 + part + 1;
      if (k !== key) {
        const p = this.plane(l, pr[x]!, part, palette);
        used.add(p);
        out = p.image.indices;
        key = k;
      }
      out![row + x] = c;
    }
  }

  private plane(layer: number, prio: number, part: number, palette: Palette): OptPlane {
    const key = layer * 32 + prio * 16 + part + 1;
    let p = this.planes.get(key);
    if (!p) {
      const image = new IndexedImage(this.w, this.h, undefined, { palette });
      this.planes.set(key, (p = { layer, prio, part, image }));
    }
    return p;
  }
}

export { OptPlane, SnesStageOpt };
