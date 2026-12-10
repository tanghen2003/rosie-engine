// Console setup: the one-time uploads, and the per-scene tile sets and registers.
//
// The game is laid out for 256 pixels. On a wider console (up to MAX_WIDTH) the field
// shows more of the map, and everything else (windows, battle, title logo) is centered:
// uiOffset() is how far the 256-wide layout moves right.
//
// The BG tile area holds one set at a time (field, a battle backdrop, or the Mode 7
// plane). The id of the loaded set is kept in VRAM itself (VRAM.marker), so a restored
// console snapshot always knows what it holds.
import { LAYER, SnesConsole, VirtualSnesPpu, mode7Words, toRgb15 } from '@rosie-engine/snes';
import { BACKDROPS, FIELD_WORDS, OBJ_WORDS, TEXT_WORDS, VRAM, fieldCgram } from './assets.js';
import { MODE7_MAP, MODE7_PIXELS, MODE7_COLORS } from './mode7.js';

const SET = { field: 1, coast: 2, shrine: 3, title: 4 } as const;

// Widest picture: the field's BG1/BG2 maps are 64 tiles (512 pixels) wide and the view
// needs one spare metatile column to stream into.
const MAX_WIDTH = 480;
const uiOffset = (p: VirtualSnesPpu) => (p.width - 256) >> 1;

function prepareConsole(c: SnesConsole) {
  if (c.width > MAX_WIDTH || c.height !== 224)
    throw new RangeError(`Saltwind Saga needs a picture 256-${MAX_WIDTH} wide and 224 high`);
  const p = c.ppu;
  p.writeVram(VRAM.textChars, TEXT_WORDS);
  p.writeVram(VRAM.objChars, OBJ_WORDS);
  p.obj.chars = VRAM.objChars;
  p.obj.gap = 0;
  p.obj.size = 3; // 16x16 and 32x32
  c.spriteLimit = true;
}

function swapSet(p: VirtualSnesPpu, id: number, load: () => void) {
  if (p.vram[VRAM.marker] === id) return;
  load();
  p.vram[VRAM.marker] = id;
}

// Mode 1 with BG1/BG2 at 64x32 and BG3 text in front of everything.
function mode1(p: VirtualSnesPpu) {
  p.mode = 1;
  p.bg3Priority = true;
  Object.assign(p.bg[0]!, {
    tilemap: VRAM.bg1Map,
    mapSize: 1,
    chars: VRAM.bgChars,
    bigTiles: false,
    mosaic: true,
  });
  Object.assign(p.bg[1]!, {
    tilemap: VRAM.bg2Map,
    mapSize: 1,
    chars: VRAM.bgChars,
    bigTiles: false,
    mosaic: true,
  });
  Object.assign(p.bg[2]!, {
    tilemap: VRAM.textMap,
    mapSize: 1,
    chars: VRAM.textChars,
    bigTiles: false,
    scrollX: -uiOffset(p) & 511,
    scrollY: 0,
    mosaic: false,
  });
  p.mainScreen = LAYER.BG1 | LAYER.BG2 | LAYER.BG3 | LAYER.OBJ;
  p.subScreen = 0;
  Object.assign(p.colorMath, { layers: 0, subtract: false, half: false, subScreen: false });
  p.fixedColor = 0;
}

function loadField(p: VirtualSnesPpu) {
  mode1(p);
  swapSet(p, SET.field, () => {
    p.writeVram(VRAM.bgChars, FIELD_WORDS);
    for (const w of fieldCgram()) p.writeCgram(w.index, w.colors);
  });
  p.cgram[0] = 0;
}

function loadBattle(p: VirtualSnesPpu, area: 'coast' | 'shrine') {
  mode1(p);
  p.mainScreen = LAYER.BG1 | LAYER.BG3 | LAYER.OBJ;
  const b = BACKDROPS[area];
  swapSet(p, SET[area], () => {
    p.writeVram(VRAM.bgChars, b.words);
    p.fillVram(VRAM.bg1Map, 0x800, 0);
    for (let r = 0; r < 18; r++) {
      const row = b.map.slice(r * 32, r * 32 + 32);
      p.writeVram(VRAM.bg1Map + r * 32, row);
      // The second screen is the backdrop mirrored, so a wide picture sees it continue
      // without a seam on either side.
      p.writeVram(
        VRAM.bg1Map + 0x400 + r * 32,
        row.reverse().map((w) => w ^ 0x4000),
      );
    }
    p.writeCgram(32, b.colors);
  });
  // Backdrop color 0 shows through BG1's transparent pixels.
  p.cgram[0] = b.colors[0]!;
  p.bg[0]!.scrollX = -uiOffset(p) & 511;
  p.bg[0]!.scrollY = 0;
}

function loadTitle(p: VirtualSnesPpu) {
  p.mode = 7;
  p.mainScreen = LAYER.BG1 | LAYER.OBJ;
  p.subScreen = 0;
  p.bg[0]!.mosaic = false;
  swapSet(p, SET.title, () => {
    p.writeVram(0, mode7Words(MODE7_MAP, MODE7_PIXELS));
    p.writeCgram(0, MODE7_COLORS.map(toRgb15));
  });
  Object.assign(p.mode7, { wrap: 'repeat', flipX: false, flipY: false });
}

export { SET, MAX_WIDTH, uiOffset, prepareConsole, mode1, loadField, loadBattle, loadTitle };
