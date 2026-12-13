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
// Registers (fields below) cover BG modes 0-7 (2, 4 and 6 with offset-per-tile; 5 and 6
// hi-res), 8x8/16x16 BG tiles, all six
// sprite size pairs, main/sub screens, color math (add/subtract, half, fixed color or sub
// screen), master brightness, forced blank, mosaic and Mode 7.
//
// HDMA: `setHdma` takes per-scanline register writes as plain data (scroll, fixed color,
// brightness, Mode 7 matrix, CGRAM colors, screen masks). They apply from their line to
// the end of the frame, on top of the register values above, and persist across frames
// until replaced, like the NES scroll splits. This is how SNES games did gradients,
// parallax bands, wavy water and Mode 7 perspective.
// Windows: two horizontal spans (`windows`, per line through HDMA) that hide layers on
// the main or sub screen (`window.main` / `window.sub`) and limit color math
// (`window.color`): see WindowRegs. This is how SNES games did spotlights, iris wipes and
// split-screen masks.
// HDMA can also switch the BG mode ('mode') and a layer's tilemap / tile address
// ('bgRegs') from a line on, e.g. a Mode 7 floor above a mode 1 status bar.
// Direct color (`directColor`): 8bpp layers (mode 3 BG1, Mode 7) give BGR555 straight
// from the pixel value (bbgggrrr) and the tilemap entry's palette bits, not from CGRAM.
// EXTBG (`extBg`): in Mode 7, BG2 shows the same plane with pixel bit 7 as its priority
// and the low seven bits as its color.
// Not modelled: hi-res modes 5/6, offset-per-tile mode 2/4/6, interlace, sprite
// range/time-over flags beyond counting.
//
// Bigger picture (a ROSIE extension, not SNES hardware): `width` may be any integer from
// 256 (default) to 640 and `height` from 224 (default) to 360, e.g. 398x224 or 640x360 for
// 16:9.
// - Backgrounds show more of their tilemaps. Use a map wider than the picture so it is not
//   repeated on screen: 64 entries (`mapSize` 1 or 3, 512 pixels with 8x8 tiles) up to
//   width 432, `mapSize` 4 (128x64 entries, 1024x512 pixels; eight screens, 0x2000 words)
//   or 16x16 tiles beyond.
// - Sprites: on a wide picture X has eleven bits (`oamXHigh` holds bits 9-10) and is
//   -1024..1023, so sprites reach the whole picture and still slide in from the left; on a
//   tall one Y has nine (`oamYHigh`) and wraps at 512 instead of 256. At 256x224 X is nine
//   bits (-256..255) and Y eight, as on hardware.

import {
  BgMode,
  layerMapAddress,
  BgLayer,
  newLayer,
  OBJ_SIZES,
  ObjRegs,
  LAYER,
  ColorMath,
  Mode7Regs,
  SnesSprite,
  HdmaWrite,
  WindowRegs,
  newWindowRegs,
  DEFAULT_WINDOW,
} from './SnesRegisters.js';
import { hideAll, highBitsFromImage, packSprites } from './SnesOam.js';

const SNES_WIDTH = 256;
const SNES_HEIGHT = 224;
const SNES_MIN_WIDTH = 256;
const SNES_MAX_WIDTH = 640;
const SNES_MIN_HEIGHT = 224;
const SNES_MAX_HEIGHT = 360;
const VRAM_WORDS = 0x8000;
// One NTSC frame (the SNES runs at about 60.0988 Hz, like the NES).
const SNES_NTSC_FRAME_MS = 1000 / 60.0988;
const SNES_PAL_FRAME_MS = 1000 / 50.007;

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
  // Only present when windows are set up (missing means all off).
  window?: WindowRegs;
  // Only present when on (missing means off).
  directColor?: boolean;
  extBg?: boolean;
  hires?: boolean;
  pseudoHires?: boolean;
  interlace?: boolean;
  bgInterlace?: boolean;
  objInterlace?: boolean;
  // Only present for a bigger picture; missing means 256x224 and no extra X/Y bits.
  width?: number;
  oamXHigh?: number[];
  height?: number;
  oamYHigh?: number[];
};
// `hires`: the picture is drawn 2 * width pixels wide (half-pixels): modes 5 and 6 and
// pseudo hi-res interleave the sub screen (even half-pixels) and the main screen (odd);
// other lines draw each pixel twice. Sprites, windows and mosaic stay in `width` units.
// `interlace`: the picture is 2 * height lines tall, both fields woven together (line
// 2y + f is field f's line y); see bgInterlace / objInterlace. HDMA lines are field lines.
type VirtualSnesPpuOptions = {
  width?: number;
  height?: number;
  hires?: boolean;
  interlace?: boolean;
};

function checkInt(v: number, lo: number, hi: number, what: string) {
  if (!Number.isInteger(v) || v < lo || v > hi) throw new RangeError(`${what} ${v}`);
}

// OBJ registers for a snapshot: firstSprite only when set, so default snapshots keep
// their hashes.
function objSnapshot(o: ObjRegs): ObjRegs {
  const { firstSprite, ...rest } = o;
  return firstSprite ? { ...rest, firstSprite } : rest;
}

// A VRAM word address that is a multiple of `step`.
function checkStep(v: number, step: number, what: string): void {
  checkInt(v, 0, VRAM_WORDS - 1, what);
  if (v % step !== 0) throw new RangeError(`${what} ${v} is not a multiple of ${step}`);
}

class VirtualSnesPpu {
  readonly vram = new Uint16Array(VRAM_WORDS);
  readonly cgram = new Uint16Array(256);
  readonly oam = new Uint8Array(544);
  // Bits 9-10 of each sprite's X (0..3), used only on a wide picture.
  readonly oamXHigh = new Uint8Array(128);
  // Bit 8 of each sprite's Y (0 or 1), used only on a tall picture.
  readonly oamYHigh = new Uint8Array(128);
  // Picture size in pixels.
  readonly width: number;
  readonly height: number;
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
  // Direct color for 8bpp layers (CGWSEL bit 0); off as on power-up.
  directColor = false;
  // EXTBG (SETINI bit 6): Mode 7's BG2 with per-pixel priority.
  extBg = false;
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
  // Windows (see WindowRegs); all off by default.
  readonly window: WindowRegs = newWindowRegs();
  private hdmaWrites: HdmaWrite[] = [];
  // Bumped on every change to that memory; renderers and debug views may skip work.
  readonly revisions = { vram: 0, cgram: 0, oam: 0 };

  // Hi-res output (fixed at construction, see VirtualSnesPpuOptions).
  readonly hires: boolean;
  // Pseudo hi-res (SETINI bit 3): on a hires PPU, every mode interleaves sub and main
  // screen half-pixels. No effect on a PPU without `hires`.
  pseudoHires = false;
  // Interlace output (fixed at construction, see VirtualSnesPpuOptions).
  readonly interlace: boolean;
  // Screen interlace (SETINI bit 0): on an interlace PPU, modes 5 and 6 read BG line
  // 2y + field, doubling their vertical resolution. Other modes draw each line twice.
  bgInterlace = false;
  // OBJ interlace (SETINI bit 1): each line shows every other sprite row (field 0 on a PPU
  // without `interlace`), so sprites look half as tall.
  objInterlace = false;

  constructor(options: VirtualSnesPpuOptions = {}) {
    const width = options.width ?? SNES_WIDTH,
      height = options.height ?? SNES_HEIGHT;
    if (!Number.isInteger(width) || width < SNES_MIN_WIDTH || width > SNES_MAX_WIDTH)
      throw new RangeError(
        `SNES PPU width ${width}: must be an integer in ${SNES_MIN_WIDTH}..${SNES_MAX_WIDTH}`,
      );
    if (!Number.isInteger(height) || height < SNES_MIN_HEIGHT || height > SNES_MAX_HEIGHT)
      throw new RangeError(
        `SNES PPU height ${height}: must be an integer in ${SNES_MIN_HEIGHT}..${SNES_MAX_HEIGHT}`,
      );
    this.width = width;
    this.height = height;
    this.hires = options.hires ?? false;
    this.interlace = options.interlace ?? false;
    hideAll(this.oam, this.oamXHigh, this.oamYHigh, this);
  }

  // Wider than 256 / taller than 224: sprite X / Y have extra bits.
  get wide(): boolean {
    return this.width !== SNES_WIDTH;
  }
  get tall(): boolean {
    return this.height !== SNES_HEIGHT;
  }

  // Screen X of sprite `index` (0..127): -256..255, or -1024..1023 on a wide picture.
  spriteX(index: number): number {
    const hi = (this.oam[512 + (index >> 2)]! >> ((index & 3) * 2)) & 1;
    const x9 = this.oam[index * 4]! | (hi << 8);
    if (!this.wide) return x9 >= 256 ? x9 - 512 : x9;
    const x11 = x9 | (this.oamXHigh[index]! << 9);
    return x11 >= 1024 ? x11 - 2048 : x11;
  }

  // Top line of sprite `index`: 0..255, or 0..511 on a tall picture (both wrap).
  spriteY(index: number): number {
    return this.oam[index * 4 + 1]! | (this.oamYHigh[index]! << 8);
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
    return layerMapAddress(this.bg[layer]!, column, row);
  }

  setMapEntry(layer: number, column: number, row: number, word: number): void {
    this.vram[this.mapAddress(layer, column, row)] = word & 0xffff;
    this.revisions.vram++;
  }

  // The 544-byte OAM image, as an OAM DMA would copy it.
  setOamBytes(bytes: ArrayLike<number>): void {
    if (bytes.length !== 544) throw new RangeError('OAM image must be 544 bytes');
    for (let i = 0; i < 544; i++) this.oam[i] = bytes[i]! & 0xff;
    // The image holds nine X bits and eight Y bits: see highBitsFromImage.
    highBitsFromImage(this.oam, this.oamXHigh, this.oamYHigh, this, SNES_HEIGHT);
    this.revisions.oam++;
  }

  // OAM from sprites (first 128 used); the rest are moved below the picture.
  setSprites(sprites: readonly SnesSprite[]): void {
    packSprites(this.oam, this.oamXHigh, this.oamYHigh, this, sprites);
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
      y: this.spriteY(index),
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
      if (!Number.isInteger(w.line) || w.line < last || w.line >= this.height)
        throw new RangeError(`HDMA lines must be non-decreasing within 0..${this.height - 1}`);
      last = w.line;
      if (w.target === 'cgram') checkInt(w.index, 0, 255, 'CGRAM index');
      if (w.target === 'brightness') checkInt(w.value, 0, 15, 'brightness');
      if (w.target === 'mode' && ![0, 1, 2, 3, 4, 5, 6, 7].includes(w.mode))
        throw new RangeError(`BG mode ${String(w.mode)}`);
      if (w.target === 'bgRegs') {
        checkInt(w.bg, 0, 3, 'BG');
        // As BGnSC and BG12NBA hold them: maps on 0x400-word steps, tiles on 0x1000.
        if (w.tilemap !== undefined) checkStep(w.tilemap, 0x400, 'tilemap address');
        if (w.chars !== undefined) checkStep(w.chars, 0x1000, 'tile address');
      }
      if (w.target === 'window' && w.window !== 0 && w.window !== 1)
        throw new RangeError(`window ${String(w.window)}`);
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
      obj: objSnapshot(this.obj),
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
    // Left out when unused so default snapshots (and their hashes) stay as they were.
    if (JSON.stringify(this.window) !== DEFAULT_WINDOW) s.window = structuredClone(this.window);
    if (this.directColor) s.directColor = true;
    if (this.extBg) s.extBg = true;
    // Left out at 256x224 for the same reason.
    if (this.wide) {
      s.width = this.width;
      s.oamXHigh = Array.from(this.oamXHigh);
    }
    if (this.hires) s.hires = true;
    if (this.pseudoHires) s.pseudoHires = true;
    if (this.interlace) s.interlace = true;
    if (this.bgInterlace) s.bgInterlace = true;
    if (this.objInterlace) s.objInterlace = true;
    if (this.tall) {
      s.height = this.height;
      s.oamYHigh = Array.from(this.oamYHigh);
    }
    return s;
  }

  restore(s: SnesPpuSnapshot): void {
    if (s.vram.length !== VRAM_WORDS || s.cgram.length !== 256 || s.oam.length !== 544)
      throw new RangeError('invalid SNES PPU snapshot');
    const width = s.width ?? SNES_WIDTH,
      height = s.height ?? SNES_HEIGHT;
    if (width !== this.width || height !== this.height)
      throw new RangeError(
        `SNES PPU snapshot is ${width}x${height}, this PPU ${this.width}x${this.height}`,
      );
    if ((s.hires ?? false) !== this.hires)
      throw new RangeError(
        `SNES PPU snapshot is ${s.hires ? '' : 'not '}hi-res, this PPU is${this.hires ? '' : ' not'}`,
      );
    if ((s.interlace ?? false) !== this.interlace)
      throw new RangeError(
        `SNES PPU snapshot is ${s.interlace ? '' : 'not '}interlaced, this PPU is${this.interlace ? '' : ' not'}`,
      );
    if ((this.wide && s.oamXHigh?.length !== 128) || (this.tall && s.oamYHigh?.length !== 128))
      throw new RangeError('invalid SNES PPU snapshot');
    this.vram.set(s.vram);
    this.cgram.set(s.cgram);
    this.oam.set(s.oam);
    for (let i = 0; i < 128; i++) {
      this.oamXHigh[i] = (s.oamXHigh?.[i] ?? 0) & 3;
      this.oamYHigh[i] = (s.oamYHigh?.[i] ?? 0) & 1;
    }
    this.mode = s.mode;
    this.bg3Priority = s.bg3Priority;
    s.bg.forEach((l, i) => Object.assign(this.bg[i]!, l));
    const { firstSprite, ...obj } = s.obj;
    Object.assign(this.obj, obj);
    if (firstSprite) this.obj.firstSprite = firstSprite & 127;
    else delete this.obj.firstSprite;
    this.mainScreen = s.mainScreen;
    this.subScreen = s.subScreen;
    Object.assign(this.colorMath, s.colorMath);
    this.fixedColor = s.fixedColor;
    this.brightness = s.brightness;
    this.forceBlank = s.forceBlank;
    this.directColor = s.directColor ?? false;
    this.extBg = s.extBg ?? false;
    this.pseudoHires = s.pseudoHires ?? false;
    this.bgInterlace = s.bgInterlace ?? false;
    this.objInterlace = s.objInterlace ?? false;
    this.mosaicSize = s.mosaicSize;
    Object.assign(this.mode7, s.mode7);
    const win = structuredClone(s.window ?? newWindowRegs());
    this.window.spans = win.spans;
    this.window.layers = win.layers;
    Object.assign(this.window, {
      main: win.main,
      sub: win.sub,
      clip: win.clip,
      prevent: win.prevent,
    });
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
  SNES_MIN_HEIGHT,
  SNES_MAX_HEIGHT,
  SNES_NTSC_FRAME_MS,
  SNES_PAL_FRAME_MS,
  VRAM_WORDS,
  SnesPpuSnapshot,
  VirtualSnesPpuOptions,
  VirtualSnesPpu,
};
export {
  BgMode,
  MapSize,
  mapEntries,
  layerMapAddress,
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
  WindowSpan,
  WindowLogic,
  LayerWindow,
  ColorWindowMode,
  WindowRegs,
} from './SnesRegisters.js';
