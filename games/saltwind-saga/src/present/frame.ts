// One frame's worth of writes collected before they go to the console: the BG3 text layer
// (windows and words), HDMA writes and the sprite list.
//
// Text cells are in the 256-wide layout (columns 0-31). The BG3 map is 64 wide, so on a
// wider picture a window may also reach columns -16..-1 and 32..47, either side of it.
import {
  HdmaWrite,
  SnesSprite,
  VirtualSnesPpu,
  mapEntry,
  mixRgb15,
  rgb15,
} from '@rosie-engine/snes';
import { SpriteImage, TEXT_TILE, VRAM, charIndex } from './assets.js';

// BG3 palettes (ink colors): 0 white, 1 grey, 2 gold, 3 pale blue.
const INK = [rgb15(248, 248, 248), rgb15(136, 136, 152), rgb15(248, 216, 96), rgb15(160, 208, 248)];
const SHADOW = rgb15(8, 8, 32);
const WINDOW_TOP = rgb15(32, 56, 200),
  WINDOW_BOTTOM = rgb15(8, 8, 72);

class Frame {
  readonly text = new Uint16Array(64 * 32);
  readonly hdma: HdmaWrite[] = [];
  readonly sprites: SnesSprite[] = [];
  // Added to every sprite's X: centers screen-fixed scenes on a wide picture.
  ox = 0;

  // A window of w x h cells at cell (x, y): frame, fill, and a vertical gradient of the
  // fill color done with HDMA (one CGRAM write per line per text palette).
  window(x: number, y: number, w: number, h: number) {
    for (let r = 0; r < h; r++)
      for (let c = 0; c < w; c++) {
        const top = r === 0,
          bottom = r === h - 1,
          left = c === 0,
          right = c === w - 1;
        let tile: number = TEXT_TILE.fill;
        if (top) tile = TEXT_TILE.frame + (left ? 0 : right ? 2 : 1);
        else if (bottom) tile = TEXT_TILE.frame + (left ? 5 : right ? 7 : 6);
        else if (left) tile = TEXT_TILE.frame + 3;
        else if (right) tile = TEXT_TILE.frame + 4;
        this.put(x + c, y + r, mapEntry(tile, { priority: true }));
      }
    const y0 = y * 8,
      lines = h * 8;
    for (let l = 0; l < lines; l += 2) {
      const line = y0 + l;
      if (line >= 224) break;
      const color = mixRgb15(WINDOW_TOP, WINDOW_BOTTOM, Math.floor((l * 16) / lines));
      for (let p = 0; p < 4; p++)
        this.hdma.push({ line, target: 'cgram', index: p * 4 + 1, color });
    }
  }

  // Text at cell (x, y); '\n' starts a new line. `onWindow` picks the font drawn on the
  // window fill (true) or on transparency.
  print(x: number, y: number, str: string, ink = 0, onWindow = true) {
    let cx = x,
      cy = y;
    const base = onWindow ? TEXT_TILE.font : TEXT_TILE.fontClear;
    for (const ch of str) {
      if (ch === '\n') {
        cx = x;
        cy++;
        continue;
      }
      this.put(cx++, cy, mapEntry(base + charIndex(ch), { palette: ink, priority: true }));
    }
  }

  put(x: number, y: number, word: number) {
    if (x < -16 || x >= 48 || y < 0 || y >= 32) return;
    const col = x & 63;
    this.text[(col >> 5) * 0x400 + y * 32 + (col & 31)] = word;
  }

  // A packed image at screen position (x, y).
  image(
    img: SpriteImage,
    x: number,
    y: number,
    palette: number,
    o: { priority?: number; hflip?: boolean } = {},
  ) {
    for (const part of img.parts) {
      const size = part.large ? 32 : 16;
      // Flipped, a part's pixel u lands at w - 1 - (dx + u): the part moves to w - size - dx.
      const dx = o.hflip ? img.w - size - part.dx : part.dx;
      this.sprites.push({
        x: this.ox + x + dx,
        y: (y + part.dy) & 255,
        tile: part.tile,
        palette,
        priority: o.priority ?? 2,
        hflip: o.hflip,
        large: part.large,
      });
    }
  }

  // Sends everything to the PPU.
  commit(ppu: VirtualSnesPpu, extraHdma: readonly HdmaWrite[] = []) {
    ppu.writeVram(VRAM.textMap, this.text);
    const all = [...extraHdma, ...this.hdma].map((w, i) => ({ w, i }));
    all.sort((a, b) => a.w.line - b.w.line || a.i - b.i);
    ppu.setHdma(all.map((a) => a.w));
    ppu.setSprites(this.sprites.slice(0, 128));
  }
}

// Text palettes into CGRAM 0-15 (the fill color 1 of each is set by window HDMA).
function textPalettes(ppu: VirtualSnesPpu) {
  for (let p = 0; p < 4; p++) ppu.writeCgram(p * 4 + 1, [WINDOW_BOTTOM, SHADOW, INK[p]!]);
}

export { Frame, textPalettes, INK };
