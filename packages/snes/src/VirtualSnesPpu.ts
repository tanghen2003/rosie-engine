// Virtual SNES picture unit: the video state a game writes to, without timing emulation.
//
// As on the NES side, the game never touches a canvas: it writes VRAM, CGRAM, OAM and
// registers here and a renderer (SnesRenderer) turns them into pixels. Everything is
// typed arrays, numbers and plain objects, so it snapshots, hashes and restores.
//
// Memory:
//   vram   32768 words (64 KiB): tiles and tilemaps, addressed in words
//   cgram  256 BGR555 colors. Backgrounds use 0-127 (0 is the backdrop), sprites 128-255
//   oam    128 sprites, set through `setSprites` (SnesSprite) and stored as the hardware's
//          544-byte image (`oam`), so a snapshot is a byte copy
//
// Registers (fields below) cover BG modes 0, 1, 3 and 7, 8x8/16x16 BG tiles, all six
// sprite size pairs, main/sub screens, color math (add/subtract, half, fixed color or sub
// screen), master brightness, forced blank, mosaic and Mode 7.
//
// HDMA: `setHdma` takes per-scanline register writes as plain data (scroll, fixed color,
// brightness, Mode 7 matrix, CGRAM colors, screen masks). They apply from their line to
// the end of the frame, on top of the register values above, and persist across frames
// until replaced, like the NES scroll splits. This is how SNES games did gradients,
// parallax bands, wavy water and Mode 7 perspective.
// Not modelled: windows, hi-res modes 5/6, offset-per-tile mode 2/4/6, interlace,
// direct color, EXTBG, sprite range/time-over flags beyond counting.
//
// Wide picture (a ROSIE extension, not SNES hardware): `width` may be any integer from 256
// (default) to 432, e.g. 398 for 16:9; the height stays 224. Backgrounds show more of their
// tilemaps (use a 64-wide map, `mapSize` 1 or 3, so a 512-pixel plane is not repeated on
// screen). Sprite X gains a tenth bit (`oamXHigh`) and becomes -512..511, so sprites reach
// the right part of the picture and can still slide in from the left; at width 256 X is
// nine bits (-256..255) as on hardware.

const SNES_WIDTH = 256;
const SNES_HEIGHT = 224;
const SNES_MIN_WIDTH = 256;
const SNES_MAX_WIDTH = 432;
const VRAM_WORDS = 0x8000;
// One NTSC frame (the SNES runs at about 60.0988 Hz, like the NES).
const SNES_NTSC_FRAME_MS = 1000 / 60.0988;
const SNES_PAL_FRAME_MS = 1000 / 50.007;

type BgMode = 0 | 1 | 3 | 7;
// Tilemap size in 32x32-entry screens: 0 = 32x32, 1 = 64x32, 2 = 32x64, 3 = 64x64.
type MapSize = 0 | 1 | 2 | 3;

type BgLayer = {
  // Word address of the tilemap (a multiple of 0x400) and of the tile data (of 0x1000).
  tilemap: number;
  mapSize: MapSize;
  chars: number;
  // 16x16 tiles: entry n draws tiles n, n+1, n+16, n+17.
  bigTiles: boolean;
  scrollX: number;
  scrollY: number;
  mosaic: boolean;
};

// Sprite size pairs (small/large), as the hardware's OBJ size select 0..5.
const OBJ_SIZES = [
  [8, 16],
  [8, 32],
  [8, 64],
  [16, 32],
  [16, 64],
  [32, 64],
] as const;
type ObjSizeSelect = 0 | 1 | 2 | 3 | 4 | 5;

type ObjRegs = {
  // Word address of sprite tiles 0-255 (a multiple of 0x2000); tiles 256-511 start
  // (gap + 1) * 0x1000 words after it.
  chars: number;
  gap: number;
  size: ObjSizeSelect;
};

// Screen-layer bits for mainScreen, subScreen and colorMath.layers.
const LAYER = { BG1: 1, BG2: 2, BG3: 4, BG4: 8, OBJ: 16, BACKDROP: 32 } as const;

type ColorMath = {
  // Layers whose pixels get math (LAYER bits). Sprites take part only with palettes 4-7.
  layers: number;
  subtract: boolean;
  half: boolean;
  // true: the other operand is the sub screen (fixed color where it is transparent);
  // false: always the fixed color.
  subScreen: boolean;
};

type Mode7Wrap = 'repeat' | 'clear' | 'tile0';
type Mode7Regs = {
  // Matrix in signed 8.8 fixed point (256 = 1.0), -32768..32767.
  a: number;
  b: number;
  c: number;
  d: number;
  // Center of rotation and scroll, in plane pixels (signed 13-bit, like the hardware).
  centerX: number;
  centerY: number;
  scrollX: number;
  scrollY: number;
  wrap: Mode7Wrap;
  flipX: boolean;
  flipY: boolean;
};

// A sprite as games think of it. x is -256..255 (wraps; -512..511 on a wide picture),
// y 0..255 (top line, wraps).
type SnesSprite = {
  x: number;
  y: number;
  tile: number; // 0..511
  palette?: number; // 0..7 → CGRAM 128 + palette * 16
  priority?: number; // 0..3
  hflip?: boolean;
  vflip?: boolean;
  large?: boolean;
};

type HdmaWrite =
  | { line: number; target: 'scroll'; bg: 0 | 1 | 2 | 3; x: number; y: number }
  | { line: number; target: 'fixedColor'; color: number }
  | { line: number; target: 'brightness'; value: number }
  | { line: number; target: 'mode7'; a: number; b: number; c: number; d: number }
  | { line: number; target: 'cgram'; index: number; color: number }
  | { line: number; target: 'mainScreen'; mask: number }
  | { line: number; target: 'subScreen'; mask: number };

type SnesPpuSnapshot = {
  vram: number[];
  cgram: number[];
  oam: number[];
  mode: BgMode;
  bg3Priority: boolean;
  bg: BgLayer[];
  obj: ObjRegs;
  mainScreen: number;
  subScreen: number;
  colorMath: ColorMath;
  fixedColor: number;
  brightness: number;
  forceBlank: boolean;
  mosaicSize: number;
  mode7: Mode7Regs;
  hdma: HdmaWrite[];
  // Only present for a wide picture; missing means 256 and no tenth X bits.
  width?: number;
  oamXHigh?: number[];
};
type VirtualSnesPpuOptions = { width?: number };

function newLayer(): BgLayer {
  return {
    tilemap: 0,
    mapSize: 0,
    chars: 0,
    bigTiles: false,
    scrollX: 0,
    scrollY: 0,
    mosaic: false,
  };
}

// Unused sprites sit at x = -256, y = 224: outside the picture for every size and wrap.
// On a wide picture their tenth X bit is set too, so they stay at -256 and not +256.
function hideAll(oam: Uint8Array, xHigh: Uint8Array, wide: boolean) {
  oam.fill(0);
  for (let i = 0; i < 128; i++) oam[i * 4 + 1] = 0xe0;
  oam.fill(0x55, 512);
  xHigh.fill(wide ? 1 : 0);
}

function checkInt(v: number, lo: number, hi: number, what: string) {
  if (!Number.isInteger(v) || v < lo || v > hi) throw new RangeError(`${what} ${v}`);
}

class VirtualSnesPpu {
  readonly vram = new Uint16Array(VRAM_WORDS);
  readonly cgram = new Uint16Array(256);
  readonly oam = new Uint8Array(544);
  // Tenth bit of each sprite's X (0 or 1), used only on a wide picture.
  readonly oamXHigh = new Uint8Array(128);
  // Picture width in pixels; the height is always SNES_HEIGHT.
  readonly width: number;
  mode: BgMode = 1;
  // Mode 1 only: BG3 tiles with the priority bit go in front of everything.
  bg3Priority = false;
  readonly bg: readonly BgLayer[] = [newLayer(), newLayer(), newLayer(), newLayer()];
  readonly obj: ObjRegs = { chars: 0, gap: 0, size: 3 };
  mainScreen: number = LAYER.BG1 | LAYER.BG2 | LAYER.BG3 | LAYER.OBJ;
  subScreen = 0;
  readonly colorMath: ColorMath = { layers: 0, subtract: false, half: false, subScreen: false };
  // BGR555 operand for color math when it does not use the sub screen.
  fixedColor = 0;
  // Master brightness 0 (black) .. 15 (full).
  brightness = 15;
  forceBlank = false;
  // Block size 1..16 for layers with `mosaic` set.
  mosaicSize = 1;
  readonly mode7: Mode7Regs = {
    a: 256,
    b: 0,
    c: 0,
    d: 256,
    centerX: 0,
    centerY: 0,
    scrollX: 0,
    scrollY: 0,
    wrap: 'repeat',
    flipX: false,
    flipY: false,
  };
  private hdmaWrites: HdmaWrite[] = [];
  // Bumped on every change to that memory; renderers and debug views may skip work.
  readonly revisions = { vram: 0, cgram: 0, oam: 0 };

  constructor(options: VirtualSnesPpuOptions = {}) {
    const width = options.width ?? SNES_WIDTH;
    if (!Number.isInteger(width) || width < SNES_MIN_WIDTH || width > SNES_MAX_WIDTH)
      throw new RangeError(
        `SNES PPU width ${width}: must be an integer in ${SNES_MIN_WIDTH}..${SNES_MAX_WIDTH}`,
      );
    this.width = width;
    hideAll(this.oam, this.oamXHigh, this.wide);
  }

  get wide(): boolean {
    return this.width !== SNES_WIDTH;
  }

  // Screen X of sprite `index` (0..127): -256..255, or -512..511 on a wide picture.
  spriteX(index: number): number {
    const hi = (this.oam[512 + (index >> 2)]! >> ((index & 3) * 2)) & 1;
    const x9 = this.oam[index * 4]! | (hi << 8);
    if (!this.wide) return x9 >= 256 ? x9 - 512 : x9;
    const x10 = x9 | (this.oamXHigh[index]! << 9);
    return x10 >= 512 ? x10 - 1024 : x10;
  }

  writeVram(address: number, words: ArrayLike<number>): void {
    checkInt(address, 0, VRAM_WORDS - 1, 'VRAM address');
    for (let i = 0; i < words.length; i++) this.vram[(address + i) & 0x7fff] = words[i]! & 0xffff;
    this.revisions.vram++;
  }

  // Fills `count` words with one value (clearing a tilemap, for example).
  fillVram(address: number, count: number, word = 0): void {
    checkInt(address, 0, VRAM_WORDS - 1, 'VRAM address');
    for (let i = 0; i < count; i++) this.vram[(address + i) & 0x7fff] = word & 0xffff;
    this.revisions.vram++;
  }

  writeCgram(index: number, colors: ArrayLike<number>): void {
    checkInt(index, 0, 255, 'CGRAM index');
    if (index + colors.length > 256) throw new RangeError('CGRAM write past entry 255');
    for (let i = 0; i < colors.length; i++) this.cgram[index + i] = colors[i]! & 0x7fff;
    this.revisions.cgram++;
  }

  // Tilemap cell of a layer (tile column/row in entries, wrapping in the map's size).
  mapAddress(layer: number, column: number, row: number): number {
    const l = this.bg[layer]!;
    const wide = l.mapSize & 1,
      tall = l.mapSize & 2;
    const cx = column & (wide ? 63 : 31),
      cy = row & (tall ? 63 : 31);
    let screen = 0;
    if (wide) screen += cx >> 5;
    if (tall) screen += (cy >> 5) * (wide ? 2 : 1);
    return (l.tilemap + screen * 0x400 + (cy & 31) * 32 + (cx & 31)) & 0x7fff;
  }

  setMapEntry(layer: number, column: number, row: number, word: number): void {
    this.vram[this.mapAddress(layer, column, row)] = word & 0xffff;
    this.revisions.vram++;
  }

  // The 544-byte OAM image, as an OAM DMA would copy it.
  setOamBytes(bytes: ArrayLike<number>): void {
    if (bytes.length !== 544) throw new RangeError('OAM image must be 544 bytes');
    for (let i = 0; i < 544; i++) this.oam[i] = bytes[i]! & 0xff;
    // The image holds nine X bits: on a wide picture, sign-extend them so every sprite
    // keeps the position it would have at width 256.
    for (let i = 0; i < 128; i++)
      this.oamXHigh[i] = this.wide ? (this.oam[512 + (i >> 2)]! >> ((i & 3) * 2)) & 1 : 0;
    this.revisions.oam++;
  }

  // OAM from sprites (first 128 used); the rest are moved below the picture.
  setSprites(sprites: readonly SnesSprite[]): void {
    const oam = this.oam,
      wide = this.wide;
    hideAll(oam, this.oamXHigh, wide);
    const n = Math.min(128, sprites.length);
    for (let i = 0; i < n; i++) {
      const s = sprites[i]!;
      const tile = s.tile & 0x1ff,
        x = s.x & (wide ? 0x3ff : 0x1ff);
      const palette = (s.palette ?? 0) & 7,
        priority = (s.priority ?? 2) & 3;
      oam[i * 4] = x & 0xff;
      oam[i * 4 + 1] = s.y & 0xff;
      oam[i * 4 + 2] = tile & 0xff;
      oam[i * 4 + 3] =
        (tile >> 8) |
        (palette << 1) |
        (priority << 4) |
        (s.hflip ? 0x40 : 0) |
        (s.vflip ? 0x80 : 0);
      this.oamXHigh[i] = wide ? x >> 9 : 0;
      const hi = ((x >> 8) & 1) | (s.large ? 2 : 0),
        shift = (i & 3) * 2;
      oam[512 + (i >> 2)] = (oam[512 + (i >> 2)]! & ~(3 << shift)) | (hi << shift);
    }
    this.revisions.oam++;
  }

  // One sprite read back from OAM.
  sprite(index: number): Required<SnesSprite> {
    checkInt(index, 0, 127, 'sprite');
    const o = this.oam;
    const hi = (o[512 + (index >> 2)]! >> ((index & 3) * 2)) & 3;
    const attr = o[index * 4 + 3]!;
    return {
      x: this.spriteX(index),
      y: o[index * 4 + 1]!,
      tile: o[index * 4 + 2]! | ((attr & 1) << 8),
      palette: (attr >> 1) & 7,
      priority: (attr >> 4) & 3,
      hflip: (attr & 0x40) !== 0,
      vflip: (attr & 0x80) !== 0,
      large: (hi & 2) !== 0,
    };
  }

  // Width and height of a sprite of each size under the current size select.
  spriteSize(large: boolean): number {
    return OBJ_SIZES[this.obj.size]![large ? 1 : 0];
  }

  get hdma(): readonly HdmaWrite[] {
    return this.hdmaWrites;
  }

  // Replaces the HDMA writes. Lines must be integers in 0..223 and not decrease (writes on
  // one line apply in order). Pass [] to clear.
  setHdma(writes: readonly HdmaWrite[]): void {
    let last = 0;
    const next = writes.map((w) => {
      if (!Number.isInteger(w.line) || w.line < last || w.line >= SNES_HEIGHT)
        throw new RangeError('HDMA lines must be non-decreasing within 0..223');
      last = w.line;
      if (w.target === 'cgram') checkInt(w.index, 0, 255, 'CGRAM index');
      if (w.target === 'brightness') checkInt(w.value, 0, 15, 'brightness');
      return { ...w };
    });
    this.hdmaWrites = next;
  }

  snapshot(): SnesPpuSnapshot {
    const s: SnesPpuSnapshot = {
      vram: Array.from(this.vram),
      cgram: Array.from(this.cgram),
      oam: Array.from(this.oam),
      mode: this.mode,
      bg3Priority: this.bg3Priority,
      bg: this.bg.map((l) => ({ ...l })),
      obj: { ...this.obj },
      mainScreen: this.mainScreen,
      subScreen: this.subScreen,
      colorMath: { ...this.colorMath },
      fixedColor: this.fixedColor,
      brightness: this.brightness,
      forceBlank: this.forceBlank,
      mosaicSize: this.mosaicSize,
      mode7: { ...this.mode7 },
      hdma: this.hdmaWrites.map((w) => ({ ...w })),
    };
    // Left out at width 256 so default snapshots (and their hashes) stay as they were.
    if (this.wide) {
      s.width = this.width;
      s.oamXHigh = Array.from(this.oamXHigh);
    }
    return s;
  }

  restore(s: SnesPpuSnapshot): void {
    if (s.vram.length !== VRAM_WORDS || s.cgram.length !== 256 || s.oam.length !== 544)
      throw new RangeError('invalid SNES PPU snapshot');
    if ((s.width ?? SNES_WIDTH) !== this.width)
      throw new RangeError(
        `SNES PPU snapshot is ${s.width ?? SNES_WIDTH} wide, this PPU ${this.width}`,
      );
    if (this.wide && s.oamXHigh?.length !== 128) throw new RangeError('invalid SNES PPU snapshot');
    this.vram.set(s.vram);
    this.cgram.set(s.cgram);
    this.oam.set(s.oam);
    for (let i = 0; i < 128; i++) this.oamXHigh[i] = (s.oamXHigh?.[i] ?? 0) & 1;
    this.mode = s.mode;
    this.bg3Priority = s.bg3Priority;
    s.bg.forEach((l, i) => Object.assign(this.bg[i]!, l));
    Object.assign(this.obj, s.obj);
    this.mainScreen = s.mainScreen;
    this.subScreen = s.subScreen;
    Object.assign(this.colorMath, s.colorMath);
    this.fixedColor = s.fixedColor;
    this.brightness = s.brightness;
    this.forceBlank = s.forceBlank;
    this.mosaicSize = s.mosaicSize;
    Object.assign(this.mode7, s.mode7);
    this.setHdma(s.hdma);
    this.revisions.vram++;
    this.revisions.cgram++;
    this.revisions.oam++;
  }
}

export {
  SNES_WIDTH,
  SNES_HEIGHT,
  SNES_MIN_WIDTH,
  SNES_MAX_WIDTH,
  SNES_NTSC_FRAME_MS,
  SNES_PAL_FRAME_MS,
  VRAM_WORDS,
  BgMode,
  MapSize,
  BgLayer,
  OBJ_SIZES,
  ObjSizeSelect,
  ObjRegs,
  LAYER,
  ColorMath,
  Mode7Wrap,
  Mode7Regs,
  SnesSprite,
  HdmaWrite,
  SnesPpuSnapshot,
  VirtualSnesPpuOptions,
  VirtualSnesPpu,
};
