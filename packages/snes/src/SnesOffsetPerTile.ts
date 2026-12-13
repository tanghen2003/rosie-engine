// Offset-per-tile (BG modes 2, 4 and 6; mode 6 as mode 2, in hi-res): BG3 is not drawn; its tilemap is a table of scroll
// offsets, one per 8-pixel column of BG1 / BG2 (see drawOptLine in SnesBgLine.ts).
//
// Table entry bits: 0-9 the offset (a horizontal one uses bits 3-9; the layer keeps its
// own 3 fine bits), 13 applies to BG1, 14 applies to BG2, 15 (mode 4 only) marks a
// vertical offset. Mode 2 reads a horizontal entry on BG3's row and a vertical entry on
// the row below; mode 4 reads one entry. The table starts at BG3's scroll, so moving BG3
// picks another part of it. Screen column 0 (left of the first column boundary) never
// takes an offset.
import { VirtualSnesPpu, layerMapAddress } from './VirtualSnesPpu.js';

type OptOffset = { x?: number; y?: number };
type OptLayers = { bg1?: boolean; bg2?: boolean };

// One table entry: a horizontal (x) or vertical (y) offset for BG1 and / or BG2 (both by
// default). A vertical entry carries bit 15, which mode 4 needs and mode 2 ignores.
function optEntry(o: OptOffset & OptLayers): number {
  if ((o.x === undefined) === (o.y === undefined))
    throw new RangeError('an offset-per-tile entry takes x or y');
  const v = o.x ?? o.y!;
  if (!Number.isInteger(v)) throw new RangeError(`offset ${v}`);
  const flags = ((o.bg1 ?? true) ? 0x2000 : 0) | ((o.bg2 ?? true) ? 0x4000 : 0);
  return o.x !== undefined ? flags | (v & 0x3f8) : flags | 0x8000 | (v & 0x3ff);
}

// Writes per-column offsets into BG3's tilemap where the PPU will read them (from BG3's
// current scroll): columns[n] is screen column n, n >= 1; an entry with neither x nor y
// (or a missing one) clears the column. Modes 2 and 6 take x and y together; mode 4 one of them.
function writeOffsetColumns(
  ppu: VirtualSnesPpu,
  columns: readonly (OptOffset | undefined)[],
  o: OptLayers = {},
): void {
  const mode = ppu.mode;
  if (mode !== 2 && mode !== 4 && mode !== 6)
    throw new RangeError(`BG mode ${mode} has no offset-per-tile`);
  const bg3 = ppu.bg[2]!;
  const size = bg3.bigTiles ? 16 : 8;
  if (mode !== 4 && size === 16)
    throw new RangeError(`mode ${mode} needs 8x8 tiles on BG3 (two table rows)`);
  const c0 = columns[0];
  if (c0 && (c0.x !== undefined || c0.y !== undefined))
    throw new RangeError('screen column 0 takes no offset');
  // The same places drawOptLine reads (see bg3Entry in SnesBgLine.ts).
  const at = (n: number, dy: number) =>
    layerMapAddress(
      bg3,
      Math.floor((((n - 1) * 8 + (bg3.scrollX & ~7)) & 0xffff) / size),
      Math.floor(((bg3.scrollY + dy) & 0xffff) / size),
    );
  const put = (n: number, dy: number, word: number) => (ppu.vram[at(n, dy)] = word);
  for (let n = 1; n < columns.length; n++) {
    const c = columns[n] ?? {};
    const hasX = c.x !== undefined,
      hasY = c.y !== undefined;
    if (mode === 4) {
      if (hasX && hasY) throw new RangeError(`mode 4: column ${n} takes x or y, not both`);
      put(n, 0, hasX || hasY ? optEntry({ ...c, ...o }) : 0);
    } else {
      put(n, 0, hasX ? optEntry({ x: c.x, ...o }) : 0);
      put(n, 8, hasY ? optEntry({ y: c.y, ...o }) & 0x7fff : 0);
    }
  }
  ppu.revisions.vram++;
}

export { OptOffset, OptLayers, optEntry, writeOffsetColumns };
