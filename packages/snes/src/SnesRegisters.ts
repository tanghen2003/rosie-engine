// SNES PPU register types and their defaults: BG layers, sprites (OBJ), color math, Mode 7,
// windows and the HDMA write records. VirtualSnesPpu holds one of each.

// BG modes: 2, 4 and 6 use BG3's tilemap as an offset-per-tile table (SnesOffsetPerTile);
// 5 and 6 are hi-res (16-pixel-wide tiles, see VirtualSnesPpu `hires`).
type BgMode = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
// Tilemap size in 32x32-entry screens: 0 = 32x32, 1 = 64x32, 2 = 32x64, 3 = 64x64, and
// (ROSIE extension, for wide pictures) 4 = 128x64. Screens are stored row by row.
type MapSize = 0 | 1 | 2 | 3 | 4;
// Map size in entries (columns, rows).
function mapEntries(size: MapSize): [number, number] {
  if (size === 4) return [128, 64];
  return [size & 1 ? 64 : 32, size & 2 ? 64 : 32];
}

// VRAM word address of a tilemap cell (column/row in entries, wrapping in the map's size).
function layerMapAddress(
  l: { tilemap: number; mapSize: MapSize },
  column: number,
  row: number,
): number {
  const [columns, rows] = mapEntries(l.mapSize);
  const cx = column & (columns - 1),
    cy = row & (rows - 1);
  const screen = (cy >> 5) * (columns >> 5) + (cx >> 5);
  return (l.tilemap + screen * 0x400 + (cy & 31) * 32 + (cx & 31)) & 0x7fff;
}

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
  // Priority rotation: the sprite evaluation starts at (0..127) and wraps, so it is the
  // front-most. Absent (0) by default, and left out of snapshots then.
  firstSprite?: number;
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

// A sprite as games think of it. x is -256..255 (wraps; -1024..1023 on a wide picture),
// y 0..255 (top line, wraps; 0..511 on a tall picture, so -8 is 504).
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

// One window: pixels left..right (inclusive) are inside; left > right is an empty window.
type WindowSpan = { left: number; right: number };
// How a layer uses the windows: which ones apply (each optionally inverted) and how two
// combine. A layer with neither window enabled is never masked.
type WindowLogic = 'or' | 'and' | 'xor' | 'xnor';
type LayerWindow = {
  w1: boolean;
  w1Invert: boolean;
  w2: boolean;
  w2Invert: boolean;
  logic: WindowLogic;
};
// Where the color window forces black before math (`clip`) or turns math off (`prevent`).
type ColorWindowMode = 'never' | 'outside' | 'inside' | 'always';
type WindowRegs = {
  // Window 1 and window 2.
  spans: [WindowSpan, WindowSpan];
  // BG1..BG4, OBJ, and the color window (index 5), in LAYER bit order.
  layers: [LayerWindow, LayerWindow, LayerWindow, LayerWindow, LayerWindow, LayerWindow];
  // LAYER bits (BG1..OBJ) hidden inside their window on the main / sub screen.
  main: number;
  sub: number;
  clip: ColorWindowMode;
  prevent: ColorWindowMode;
};
const newLayerWindow = (): LayerWindow => ({
  w1: false,
  w1Invert: false,
  w2: false,
  w2Invert: false,
  logic: 'or',
});
const newWindowRegs = (): WindowRegs => ({
  spans: [
    { left: 1, right: 0 },
    { left: 1, right: 0 },
  ],
  layers: [
    newLayerWindow(),
    newLayerWindow(),
    newLayerWindow(),
    newLayerWindow(),
    newLayerWindow(),
    newLayerWindow(),
  ],
  main: 0,
  sub: 0,
  clip: 'never',
  prevent: 'never',
});
const DEFAULT_WINDOW = JSON.stringify(newWindowRegs());

type HdmaWrite =
  | { line: number; target: 'window'; window: 0 | 1; left: number; right: number }
  | { line: number; target: 'scroll'; bg: 0 | 1 | 2 | 3; x: number; y: number }
  | { line: number; target: 'fixedColor'; color: number }
  | { line: number; target: 'brightness'; value: number }
  | { line: number; target: 'mode7'; a: number; b: number; c: number; d: number }
  | { line: number; target: 'cgram'; index: number; color: number }
  | { line: number; target: 'mainScreen'; mask: number }
  | { line: number; target: 'subScreen'; mask: number }
  // BG mode (and mode 1's BG3 priority) from this line on: a Mode 7 floor above a mode 1
  // status bar, for example.
  | { line: number; target: 'mode'; mode: BgMode; bg3Priority?: boolean }
  // A layer's tilemap and/or tile address (word addresses) from this line on.
  | { line: number; target: 'bgRegs'; bg: 0 | 1 | 2 | 3; tilemap?: number; chars?: number };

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

export {
  BgMode,
  MapSize,
  mapEntries,
  layerMapAddress,
  BgLayer,
  newLayer,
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
  newWindowRegs,
  DEFAULT_WINDOW,
};
