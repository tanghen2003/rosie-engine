// Palette RAM by name instead of by address.
//
// Palette RAM is 32 entries at PPU 0x3F00: four background palettes, then four sprite
// palettes, four entries each. Entry 0 of every palette is not drawn (colour 0 is
// transparent); the screen shows the backdrop, entry 0, there. Sprite entry 0 shares its
// cell with background entry 0, as on hardware. Values are NES colour numbers (0x00-0x3F).
//
// Original data often addresses entries by their 0-31 index; `writePaletteEntries` takes
// that form.
import { VirtualPpu } from './VirtualPpu.js';

type PaletteColors = readonly [number, number, number];
type PaletteSet = {
  backdrop: number;
  background?: readonly (PaletteColors | null)[];
  sprites?: readonly (PaletteColors | null)[];
};

const PALETTE_BASE = 0x3f00;

function checkColor(c: number): void {
  if (!Number.isInteger(c) || c < 0 || c > 0x3f) throw new RangeError(`colour ${c}`);
}
function checkGroup(i: number): void {
  if (!Number.isInteger(i) || i < 0 || i > 3) throw new RangeError(`palette ${i}`);
}

// Index (0-31) of colour `color` (0-3) in background or sprite palette `group` (0-3).
function paletteIndex(kind: 'background' | 'sprite', group: number, color: number): number {
  checkGroup(group);
  if (!Number.isInteger(color) || color < 0 || color > 3) throw new RangeError(`colour ${color}`);
  return (kind === 'sprite' ? 16 : 0) + group * 4 + color;
}

function writePaletteEntries(ppu: VirtualPpu, index: number, colors: readonly number[]): void {
  if (!Number.isInteger(index) || index < 0 || index + colors.length > 32)
    throw new RangeError(`palette entries ${index}+${colors.length}`);
  colors.forEach(checkColor);
  ppu.write(PALETTE_BASE + index, colors);
}

function setBackdrop(ppu: VirtualPpu, color: number): void {
  writePaletteEntries(ppu, 0, [color]);
}

// Colours 1-3 of a palette.
function setBackgroundPalette(ppu: VirtualPpu, group: number, colors: PaletteColors): void {
  writePaletteEntries(ppu, paletteIndex('background', group, 1), colors);
}
function setSpritePalette(ppu: VirtualPpu, group: number, colors: PaletteColors): void {
  writePaletteEntries(ppu, paletteIndex('sprite', group, 1), colors);
}

// All palettes at once. Palettes not given (or null) get the backdrop in all four
// entries; the unused entry 0 of each palette is set to the backdrop too, so the RAM
// holds no stray values.
function setPalettes(ppu: VirtualPpu, set: PaletteSet): void {
  checkColor(set.backdrop);
  const entries: number[] = [];
  for (const list of [set.background ?? [], set.sprites ?? []]) {
    if (list.length > 4) throw new RangeError('at most 4 palettes of each kind');
    for (let g = 0; g < 4; g++) {
      const colors = list[g] ?? null;
      if (colors && colors.length !== 3) throw new RangeError('a palette has 3 colours');
      entries.push(set.backdrop, ...(colors ?? [set.backdrop, set.backdrop, set.backdrop]));
    }
  }
  writePaletteEntries(ppu, 0, entries);
}

export {
  PaletteColors,
  PaletteSet,
  paletteIndex,
  writePaletteEntries,
  setBackdrop,
  setBackgroundPalette,
  setSpritePalette,
  setPalettes,
};
