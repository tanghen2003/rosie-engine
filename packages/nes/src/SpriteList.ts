// Building a frame's sprites without packing attribute bytes or remembering OAM quirks.
//
// Sprite attributes are one byte on the NES: palette (bits 0-1), behind the background
// (0x20), horizontal flip (0x40), vertical flip (0x80). Everywhere here a sprite's look is
// either that byte, as original data stores it, or named options:
//   { palette: 2, flipX: true }
//
// Screen coordinates: `y` is the first scanline the sprite covers. The OAM stores one less
// (the hardware draws a sprite one line below its OAM Y); SpriteList does that conversion.
//
// Metasprites: a character made of several 8x8 (or 8x16) sprites, each part placed at
// (dx, dy) from an anchor. Flipping the whole character mirrors every part around the
// anchor (dx → -dx - 8, dy → -dy - height) and toggles each part's own flip bits, so
// part data taken from original tables (with their own attribute bytes) works unchanged.
import { NesOamEntry } from './OamMemory.js';
import { VirtualPpu } from './VirtualPpu.js';

type SpriteOptions = { palette?: number; flipX?: boolean; flipY?: boolean; behind?: boolean };
type SpriteLook = number | SpriteOptions;
type MetaspritePart = { dx: number; dy: number; tile: number; attr?: SpriteLook };
type MetaspriteOptions = SpriteOptions & { height?: 8 | 16 };

const SPRITE_FLIP_X = 0x40;
const SPRITE_FLIP_Y = 0x80;
const SPRITE_BEHIND = 0x20;
const OAM_SPRITES = 64;

function spriteAttr(look: SpriteLook = 0): number {
  if (typeof look === 'number') {
    if (!Number.isInteger(look) || look < 0 || look > 255) throw new RangeError(`attr ${look}`);
    return look & 0xe3;
  }
  const palette = look.palette ?? 0;
  if (!Number.isInteger(palette) || palette < 0 || palette > 3)
    throw new RangeError(`palette ${palette}`);
  return (
    palette |
    (look.behind ? SPRITE_BEHIND : 0) |
    (look.flipX ? SPRITE_FLIP_X : 0) |
    (look.flipY ? SPRITE_FLIP_Y : 0)
  );
}

function spriteOptions(attr: number): Required<SpriteOptions> {
  return {
    palette: attr & 3,
    behind: (attr & SPRITE_BEHIND) !== 0,
    flipX: (attr & SPRITE_FLIP_X) !== 0,
    flipY: (attr & SPRITE_FLIP_Y) !== 0,
  };
}

// `visible`: the scanlines sprites may start on (inclusive). A sprite whose `y` is outside
// is skipped, e.g. to keep sprites off a status bar or below the screen. Default 0-239;
// pass { top: 0, bottom: height - 1 } for a taller picture.
type SpriteListOptions = { visible?: { top: number; bottom: number } };

class SpriteList {
  private readonly list: NesOamEntry[] = [];
  private readonly top: number;
  private readonly bottom: number;
  // Sprites refused because 64 were already listed.
  dropped = 0;

  constructor(options: SpriteListOptions = {}) {
    this.top = options.visible?.top ?? 0;
    this.bottom = options.visible?.bottom ?? 239;
  }

  get entries(): readonly NesOamEntry[] {
    return this.list;
  }
  get length(): number {
    return this.list.length;
  }

  clear(): void {
    this.list.length = 0;
    this.dropped = 0;
  }

  // One sprite at screen position (x, y). Returns false when it is outside the visible lines
  // or the list is full (64).
  add(x: number, y: number, tile: number, look: SpriteLook = 0): boolean {
    if (!Number.isInteger(tile) || tile < 0 || tile > 255) throw new RangeError(`tile ${tile}`);
    const attr = spriteAttr(look);
    if (y < this.top || y > this.bottom) return false;
    if (this.list.length >= OAM_SPRITES) {
      this.dropped++;
      return false;
    }
    this.list.push({ x, y: y - 1, tile, attr, slot: this.list.length });
    return true;
  }

  // A character made of parts around anchor (x, y). `options` flips the whole character
  // and sets palette / behind for parts that do not set their own. Returns how many parts
  // were added.
  addMeta(
    x: number,
    y: number,
    parts: readonly MetaspritePart[],
    options: MetaspriteOptions = {},
  ): number {
    const height = options.height ?? 8;
    const whole = spriteAttr({ palette: options.palette, behind: options.behind });
    const toggle = (options.flipX ? SPRITE_FLIP_X : 0) | (options.flipY ? SPRITE_FLIP_Y : 0);
    let added = 0;
    for (const p of parts) {
      // A part's own byte keeps its palette; the character's `behind` applies to every part.
      const own =
        p.attr === undefined ? whole : spriteAttr(p.attr) | (options.behind ? SPRITE_BEHIND : 0);
      const px = options.flipX ? -p.dx - 8 : p.dx,
        py = options.flipY ? -p.dy - height : p.dy;
      if (this.add(x + px, y + py, p.tile, own ^ toggle)) added++;
    }
    return added;
  }

  // Writes the list to the PPU's OAM (unused entries hidden), as setOamEntries does.
  commit(ppu: VirtualPpu): void {
    ppu.setOamEntries(this.list);
  }
}

export {
  SpriteList,
  SpriteListOptions,
  SpriteOptions,
  SpriteLook,
  MetaspritePart,
  MetaspriteOptions,
  spriteAttr,
  spriteOptions,
  SPRITE_FLIP_X,
  SPRITE_FLIP_Y,
  SPRITE_BEHIND,
};
