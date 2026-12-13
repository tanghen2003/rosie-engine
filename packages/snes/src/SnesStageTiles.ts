// Tiles and tilemaps decoded from a VirtualSnesPpu's VRAM for SnesStage (the render2d
// translation): each BG's tileset and map, and the Mode 7 plane. Tiles are decoded again
// when the VRAM revision changes, maps only when their cells change.
import {
  IndexedImage,
  Palette,
  TileMap,
  Tileset,
  tileset,
  tileMap,
  tileAttr,
} from '@rosie-engine/render2d';
import { VirtualSnesPpu, mapEntries } from './VirtualSnesPpu.js';

class SnesStageTiles {
  private readonly tiles = new Map<string, { revision: number; tiles: Tileset }>();
  private readonly maps: (TileMap | null)[] = [null, null, null, null];
  private mode7: { revision: number; tiles: Tileset; map: TileMap } | null = null;

  // The palette every decoded image refers to (the draw's CGRAM).
  constructor(private readonly palette: Palette) {}

  // A BG's 1024 tiles (32 per row) at a tile address and depth.
  bgTiles(ppu: VirtualSnesPpu, chars: number, bpp: number): Tileset {
    const key = `${chars}:${bpp}`;
    const hit = this.tiles.get(key);
    if (hit && hit.revision === ppu.revisions.vram) return hit.tiles;
    const img = new IndexedImage(256, 256, undefined, { palette: this.palette });
    const vram = ppu.vram,
      px = img.indices,
      words = bpp * 4;
    for (let t = 0; t < 1024; t++) {
      const base = (chars + t * words) & 0x7fff,
        ox = (t & 31) * 8,
        oy = (t >> 5) * 8;
      for (let ty = 0; ty < 8; ty++)
        for (let x = 0; x < 8; x++) {
          const bit = 7 - x;
          let c = 0;
          for (let pair = 0; pair < bpp >> 1; pair++) {
            const w = vram[(base + pair * 8 + ty) & 0x7fff]!;
            c |= ((w >> bit) & 1) << (pair * 2);
            c |= ((w >> (bit + 8)) & 1) << (pair * 2 + 1);
          }
          px[(oy + ty) * 256 + ox + x] = c;
        }
    }
    const tiles = tileset(img, 8);
    this.tiles.set(key, { revision: ppu.revisions.vram, tiles });
    return tiles;
  }

  // A BG's map in 8x8 cells (16x16 tiles as four cells), kept while it is unchanged.
  bgMap(ppu: VirtualSnesPpu, l: number, bpp: number): TileMap {
    const layer = ppu.bg[l]!,
      big = layer.bigTiles ? 2 : 1;
    const [columns, rowsN] = mapEntries(layer.mapSize);
    const cw = columns * big,
      ch = rowsN * big;
    const tiles = new Uint16Array(cw * ch),
      attrs = new Uint8Array(cw * ch);
    const vram = ppu.vram;
    for (let row = 0; row < rowsN; row++)
      for (let col = 0; col < columns; col++) {
        const e = vram[ppu.mapAddress(l, col, row)]!;
        const flipX = (e & 0x4000) !== 0,
          flipY = (e & 0x8000) !== 0;
        const a = tileAttr({
          palette: bpp === 8 ? 0 : (e >> 10) & 7,
          flipX,
          flipY,
          front: (e & 0x2000) !== 0,
        });
        for (let dy = 0; dy < big; dy++)
          for (let dx = 0; dx < big; dx++) {
            const t =
              (e & 0x3ff) + (big === 2 ? (flipX ? 1 - dx : dx) + 16 * (flipY ? 1 - dy : dy) : 0);
            const i = (row * big + dy) * cw + col * big + dx;
            tiles[i] = (t & 0x3ff) + 1;
            attrs[i] = a;
          }
      }
    const m = this.maps[l];
    if (
      m &&
      m.width === cw &&
      m.height === ch &&
      m.tiles.every((v, i) => v === tiles[i]) &&
      m.attrs.every((v, i) => v === attrs[i])
    )
      return m;
    return (this.maps[l] = tileMap(cw, ch, tiles, attrs));
  }

  // The Mode 7 plane: 256 tiles of 8x8 (pixel bytes) and the 128x128 map (map bytes).
  mode7Plane(ppu: VirtualSnesPpu): { tiles: Tileset; map: TileMap } {
    if (this.mode7 && this.mode7.revision === ppu.revisions.vram) return this.mode7;
    const vram = ppu.vram;
    const img = new IndexedImage(8, 8 * 256, undefined, { palette: this.palette });
    for (let i = 0; i < 256 * 64; i++) img.indices[i] = vram[i]! >> 8;
    const ids = new Uint16Array(128 * 128);
    for (let i = 0; i < ids.length; i++) ids[i] = (vram[i]! & 0xff) + 1;
    const plane = {
      revision: ppu.revisions.vram,
      tiles: tileset(img, 8),
      map: tileMap(128, 128, ids),
    };
    this.mode7 = plane;
    return plane;
  }
}

export { SnesStageTiles };
