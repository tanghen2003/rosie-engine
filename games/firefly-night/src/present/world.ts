// The garden and the sky above it, written into the scroll plane row by row.
//
// The console has vertical mirroring: two nametables side by side, a plane 512 px wide and
// only 240 px (30 tile rows) tall. World row r goes to plane row r mod 30. While the view
// is not on a tile boundary vertically (panning into the morning sky and back), 31 rows
// are on screen, so the rows at the top and bottom edges share one plane row, and their
// 16x16 blocks share one attribute. Rows are written from the far edge to the near one, as
// a game streams new rows in ahead of its scroll: the row coming into view wins, and the
// other edge shows its tiles and colours. A TV hid the worst of it in overscan.
//
// With horizontal mirroring the plane is 60 rows tall but only 256 px (32 columns) wide.
// Off a tile boundary horizontally 33 columns are on screen, and the left and right ones
// share a plane column. Columns are written right to left, so the left one wins: the
// PPU's left-edge mask hides 8 px of it, and the right edge, which has no mask, shows the
// wrong tiles, and up to 16 px of wrong colours. With four-screen VRAM (on the cartridge)
// the plane is 64x60 and nothing on screen shares.
//
// The garden is 768 px wide, so the columns that can be on screen are written every frame
// (world column c goes to plane column c mod 64, or mod 32), with each block's palette:
// ground, bushes, lit sky, the sun, or sky.
import { TileLayer, VirtualPpu, setBackdrop, setBackgroundPalette } from '@rosie-engine/nes';
import { BG, MORNING, SUN_COLORS } from '../content/art.js';
import { BUSHES, SCREEN, TREES } from '../content/tuning.js';
import { State, Vram } from '../sim/state.js';
import { panTarget } from '../sim/camera.js';
import { GLOW_PALETTE, Glow, glowOf, glowRing } from './glow.js';
import { Banner, bannerOf, letterAt } from './banner.js';

// The scroll plane's size in tiles.
const planeRows = (s: State) => (s.settings.vram === Vram.Vertical ? 30 : 60);
const planeColumns = (s: State) => (s.settings.vram === Vram.Horizontal ? 32 : 64);
const wrapRow = (r: number, rows: number) => ((r % rows) + rows) % rows;
const GROUND_PALETTE = 0,
  BUSH_PALETTE = 1,
  SKY_PALETTE = 2,
  SUN_PALETTE = 3; // shares palette 3 with the jar's light; they are never on screen together
const HUD_ROWS = 2; // world rows 0-1 are under the score line while the view is on the garden
const SUN_ROW = -16; // the sun's top tile row, above the garden
const SUN_SIZE = 4; // tiles

// What this frame adds to the fixed world: the jar's light, where the sun is (it keeps its
// place on screen) and the banner text.
type Scene = { glow: Glow; sunAt: number; banner: Banner };

// The sky tile at world (column, row): a fixed scatter of stars.
function skyTile(c: number, r: number): number {
  const h = Math.imul(c * 31 + r * 977 + 7, 0x9e3779b1) >>> 27; // 0..31
  if (h === 0) return BG.star;
  if (h < 3) return BG.starDim;
  return BG.sky;
}

// 0 = no bush, 1 = left half, 2 = right half.
function bushPart(c: number): number {
  if (BUSHES.includes(c)) return 1;
  return BUSHES.includes(c - 1) ? 2 : 0;
}

// The tree tile at world (column, row), or -1. Crowns are 6x4 tiles, trunks 2 wide.
function treeTile(c: number, r: number): number {
  for (const t of TREES) {
    const dx = c - (t.column - 2),
      dy = r - t.top;
    if (dx >= 0 && dx < 6 && dy >= 0 && dy < 4) {
      if (dy === 0 && dx === 0) return BG.leavesLeft;
      if (dy === 0 && dx === 5) return BG.leavesRight;
      return BG.leaves;
    }
    if ((c === t.column || c === t.column + 1) && r >= t.top + 4 && r < SCREEN.groundRow)
      return c === t.column ? BG.trunkLeft : BG.trunkRight;
  }
  return -1;
}

const CLOUD_TOP = [BG.cloudTopLeft, BG.cloudTop, BG.cloudTop, BG.cloudTopRight];
const CLOUD_BOTTOM = [BG.cloudBottomLeft, BG.cloudBottom, BG.cloudBottom, BG.cloudBottomRight];

// The cloud tile at world (column, row) in the morning sky, or -1. One cloud (4x2 tiles)
// at most in each 12x3-tile cell, placed by a hash of the cell.
function cloudTile(c: number, r: number): number {
  if (r > -2 || r < -26) return -1;
  const cx = Math.floor(c / 12),
    cy = Math.floor(r / 3);
  const h = Math.imul(cx * 73 + cy * 151 + 11, 0x9e3779b1) >>> 24;
  if (h & 1) return -1;
  const dx = c - (cx * 12 + ((h >> 1) & 7)),
    dy = r - cy * 3;
  if (dx < 0 || dx > 3 || dy > 1) return -1;
  return (dy === 0 ? CLOUD_TOP : CLOUD_BOTTOM)[dx]!;
}

// The sun's first world column: it is far away, so it keeps its place on screen.
const sunColumn = (camX: number) => ((camX >> 4) << 1) + 20;

function columnTile(c: number, r: number, sunAt: number): number {
  if (r > SCREEN.groundRow) return BG.soil;
  if (r === SCREEN.groundRow) return BG.grass;
  if (r >= SCREEN.bushRow) {
    const part = bushPart(c),
      top = r === SCREEN.bushRow;
    if (part === 1) return top ? BG.bushTopLeft : BG.bushBottomLeft;
    if (part === 2) return top ? BG.bushTopRight : BG.bushBottomRight;
  }
  const tree = treeTile(c, r);
  if (tree >= 0) return tree;
  const sx = c - sunAt,
    sy = r - SUN_ROW;
  if (sx >= 0 && sx < SUN_SIZE && sy >= 0 && sy < SUN_SIZE) return BG.sun + sy * SUN_SIZE + sx;
  const cloud = cloudTile(c, r);
  return cloud >= 0 ? cloud : skyTile(c, r);
}

// A sky tile in the jar's light: the same stars on the lit colour (dim stars fade out).
function litTile(tile: number, ring: number): number {
  if (tile === BG.star) return ring === 2 ? BG.glowBrightStar : BG.glowDimStar;
  return ring === 2 ? BG.glowBright : BG.glowDim;
}

// Does the 16x16 block holding world tile (c, r) have banner letters?
function hasLetters(b: Banner, c: number, r: number): boolean {
  const c0 = c & ~1,
    r0 = r & ~1;
  return (
    letterAt(b, c0, r0) >= 0 ||
    letterAt(b, c0 + 1, r0) >= 0 ||
    letterAt(b, c0, r0 + 1) >= 0 ||
    letterAt(b, c0 + 1, r0 + 1) >= 0
  );
}

// The palette of the 16x16 block holding world tile (c, r), and its light ring.
function blockOf(c: number, r: number, scene: Scene): [number, number] {
  const { glow, sunAt, banner } = scene;
  if (hasLetters(banner, c, r)) return [SKY_PALETTE, 0]; // letters are white on any sky
  if (r >= SCREEN.groundRow) return [GROUND_PALETTE, 0];
  if (r >= SCREEN.bushRow && bushPart(c & ~1)) return [BUSH_PALETTE, 0];
  if (treeTile(c & ~1, r & ~1) >= 0) return [GROUND_PALETTE, 0]; // trees: browns and greens
  const sx = (c & ~1) - sunAt,
    sy = (r & ~1) - SUN_ROW;
  if (sx >= 0 && sx < SUN_SIZE && sy >= 0 && sy < SUN_SIZE) return [SUN_PALETTE, 0];
  const ring = glowRing(glow, c >> 1, r >> 1);
  return [ring ? GLOW_PALETTE : SKY_PALETTE, ring];
}

// One world row across the columns in view: tiles, and the palettes of its blocks.
// `columns` are in the order to write them. Every column sets its block's palette, so where
// two columns share one, the last written sets it.
function drawRow(bg: TileLayer, r: number, pr: number, columns: number[], scene: Scene) {
  for (const c of columns) {
    const [palette, ring] = blockOf(c, r, scene);
    // A block with letters uses the sky palette, so its other tiles are plain sky.
    const letter = letterAt(scene.banner, c, r);
    const boxed = letter < 0 && hasLetters(scene.banner, c, r);
    const tile = letter >= 0 ? letter : boxed ? skyTile(c, r) : columnTile(c, r, scene.sunAt);
    bg.set(c, pr, ring ? litTile(tile, ring) : tile);
    bg.setPalette(c, pr, palette);
  }
}

// The first and last world rows on screen (below the score line while it shows).
function viewRows(s: State): [number, number] {
  const top = s.camY === 0 ? HUD_ROWS : Math.floor(s.camY / 8);
  return [top, Math.floor((s.camY + 239) / 8)];
}

// The world rows on screen, in the order to write them: the row coming into view last.
function rowsInView(s: State): number[] {
  const [top, bottom] = viewRows(s);
  const rows: number[] = [];
  for (let r = top; r <= bottom; r++) rows.push(r);
  // Panning up, new rows come in at the top: write the top last.
  return panTarget(s) < s.camY ? rows.reverse() : rows;
}

// The world columns to write, in order. A 64-column plane takes the 34 around the view
// (from an even one, so whole blocks are written). A 32-column plane takes only the 33 on
// screen, right to left, so the left column wins the plane column both edges share.
function columnsInView(s: State): number[] {
  const left = Math.floor(s.camX / 8);
  const columns: number[] = [];
  if (planeColumns(s) === 32) for (let c = left + 32; c >= left; c--) columns.push(c);
  else for (let c = left & ~1; c <= (left & ~1) + 33; c++) columns.push(c);
  return columns;
}

// The sky behind every tile brightens as the view rises into the morning.
function backdropFor(camY: number): number {
  let colour: number = MORNING[0].backdrop;
  for (const m of MORNING) if (-camY >= m.from) colour = m.backdrop;
  return colour;
}

function drawWorld(ppu: VirtualPpu, s: State) {
  const bg = new TileLayer(ppu);
  const glow = glowOf(s);
  const scene: Scene = { glow, sunAt: sunColumn(s.camX), banner: bannerOf(s) };
  const rows = planeRows(s);
  const columns = columnsInView(s);
  for (const r of rowsInView(s)) drawRow(bg, r, wrapRow(r, rows), columns, scene);
  setBackgroundPalette(ppu, GLOW_PALETTE, glow ? glow.level.colors : SUN_COLORS);
  setBackdrop(ppu, backdropFor(s.camY));
}

export {
  SKY_PALETTE,
  planeRows,
  planeColumns,
  wrapRow,
  columnTile,
  viewRows,
  rowsInView,
  drawWorld,
};
