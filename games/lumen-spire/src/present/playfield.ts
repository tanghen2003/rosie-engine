// Streams the visible tower rows into nametables 0 and 2.
import { TileLayer, VirtualPpu } from '@rosie-engine/nes';
import { BG } from '../content/art.js';
import { SCREEN } from '../content/tuning.js';
import { COLUMNS, Ledge, TILE, Tower, WALL_LEFT, WALL_RIGHT, mix } from '../sim/tower.js';
import { TOWER_X } from './console.js';

function towerTile(tower: Tower, seed: number, r: number, c: number): number {
  if (c < WALL_LEFT || c > WALL_RIGHT) return BG.wall;
  switch (tower.ledgeAt(seed, r, c)) {
    case Ledge.Left:
      return BG.ledgeLeft;
    case Ledge.Right:
      return BG.ledgeRight;
    case Ledge.Mid:
      return BG.ledge;
    default:
      return (mix(seed ^ r, c) & 7) === 0 ? BG.brickWorn : BG.brick;
  }
}

function rowTiles(tower: Tower, seed: number, r: number): number[] {
  return Array.from({ length: COLUMNS }, (_, c) => towerTile(tower, seed, r, c));
}

// World tile row r is plane row r (TileLayer wraps it to r mod 60).
function drawPlayfield(tower: Tower, ppu: VirtualPpu, seed: number, camPx: number) {
  const bg = new TileLayer(ppu);
  const first = Math.floor(camPx / TILE),
    last = Math.floor((camPx + SCREEN.viewHeight) / TILE);
  for (let r = first; r <= last; r++) bg.setRow(TOWER_X, r, rowTiles(tower, seed, r));
}

export { towerTile, drawPlayfield };
