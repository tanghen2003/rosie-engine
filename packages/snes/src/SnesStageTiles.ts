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
import { VirtualSnesPpu, mapEntries, layerMapAddress } from './VirtualSnesPpu.js';

class SnesStageTiles {
  private readonly tiles = new Map<string, { revision: number; tiles: Tileset }>();
  private readonly maps = new Map<string, TileMap>();
  private readonly mode7 = new Map<number, { revision: number; tiles: Tileset; map: TileMap }>();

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
  // `tilemap` is the map's word address (HDMA may move it); `part` 0..7 keeps only the
  // cells with those palette bits (direct color draws each part with its own palette) and
  // gives null when none has them.
  bgMap(ppu: VirtualSnesPpu, l: number, bpp: number, tilemap: number, part = -1): TileMap | null {
    const layer = ppu.bg[l]!,
      at = { tilemap, mapSize: layer.mapSize },
      big = layer.bigTiles ? 2 : 1;
    const [columns, rowsN] = mapEntries(layer.mapSize);
    const cw = columns * big,
      ch = rowsN * big;
    const tiles = new Uint16Array(cw * ch),
      attrs = new Uint8Array(cw * ch);
    const vram = ppu.vram;
    let any = part < 0;
    for (let row = 0; row < rowsN; row++)
      for (let col = 0; col < columns; col++) {
        const e = vram[layerMapAddress(at, col, row)]!;
        if (part >= 0) {
          if (((e >> 10) & 7) !== part) continue;
          any = true;
        }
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
    if (!any) return null;
    const key = `${l}:${tilemap}:${part}`;
    const m = this.maps.get(key);
    if (
      m &&
      m.width === cw &&
      m.height === ch &&
      m.tiles.every((v, i) => v === tiles[i]) &&
      m.attrs.every((v, i) => v === attrs[i])
    )
      return m;
    const made = tileMap(cw, ch, tiles, attrs);
    this.maps.set(key, made);
    return made;
  }

  // The Mode 7 plane: 256 tiles of 8x8 (pixel bytes) and the 128x128 map (map bytes).
  // `ext` (EXTBG's BG2): 1 keeps the pixels with bit 7 clear, 2 those with it set, both
  // as their low seven bits.
  mode7Plane(ppu: VirtualSnesPpu, ext: 0 | 1 | 2 = 0): { tiles: Tileset; map: TileMap } {
    const hit = this.mode7.get(ext);
    if (hit && hit.revision === ppu.revisions.vram) return hit;
    const vram = ppu.vram;
    const img = new IndexedImage(8, 8 * 256, undefined, { palette: this.palette });
    for (let i = 0; i < 256 * 64; i++) {
      const v = vram[i]! >> 8;
      img.indices[i] = ext === 0 ? v : (v >> 7) + 1 === ext ? v & 0x7f : 0;
    }
    // The map is the same for every `ext`: share it (one background layer, not three).
    const other = [...this.mode7.values()].find((p) => p.revision === ppu.revisions.vram);
    let map = other?.map;
    if (!map) {
      const ids = new Uint16Array(128 * 128);
      for (let i = 0; i < ids.length; i++) ids[i] = (vram[i]! & 0xff) + 1;
      map = tileMap(128, 128, ids);
    }
    const plane = { revision: ppu.revisions.vram, tiles: tileset(img, 8), map };
    this.mode7.set(ext, plane);
    return plane;
  }
}

export { SnesStageTiles };
