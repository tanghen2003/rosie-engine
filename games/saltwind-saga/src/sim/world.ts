// Map queries: metatile names, what blocks walking, who stands where.
import { LEGEND, MAPS, MapDef, MapId } from '../content/maps.js';
import { METATILES } from '../content/tiles.js';
import { State } from './state.js';

// Doors are read like signs, so they block like walls.
const BLOCKING_EXTRA = new Set(['door']);
const DIRS = [
  [0, 1],
  [0, -1],
  [-1, 0],
  [1, 0],
] as const;

function tileName(map: MapDef, x: number, y: number): string {
  const row = map.rows[y];
  if (!row || x < 0 || x >= row.length) return 'tree';
  return LEGEND[row[x]!] ?? 'grass';
}

function solidTile(name: string): boolean {
  if (BLOCKING_EXTRA.has(name)) return true;
  const m = (METATILES as Record<string, { solid: boolean }>)[name];
  return m ? m.solid : true;
}

const mapOf = (s: State): MapDef => MAPS[s.map];

// Wanderers keep their own positions; other NPCs stand still.
function npcAt(s: State, x: number, y: number): number {
  const map = mapOf(s);
  let w = 0;
  for (let i = 0; i < map.npcs.length; i++) {
    const n = map.npcs[i]!;
    if (n.wander) {
      const p = s.wanderers[w++];
      if (
        p &&
        ((p.x === x && p.y === y) ||
          (p.moving && p.x + DIRS[p.facing]![0] === x && p.y + DIRS[p.facing]![1] === y))
      )
        return i;
    } else if (n.x === x && n.y === y) return i;
  }
  return -1;
}

function chestAt(s: State, x: number, y: number) {
  return mapOf(s).chests.find((c) => c.x === x && c.y === y) ?? null;
}

function blocked(s: State, x: number, y: number): boolean {
  return solidTile(tileName(mapOf(s), x, y)) || npcAt(s, x, y) >= 0 || chestAt(s, x, y) !== null;
}

// Wanderers of a map, placed at their homes.
function placeWanderers(map: MapId) {
  return MAPS[map].npcs
    .filter((n) => n.wander)
    .map((n) => ({ x: n.x, y: n.y, facing: 0, moveT: 0, moving: false, wait: 60 }));
}

export { DIRS, tileName, solidTile, mapOf, npcAt, chestAt, blocked, placeWanderers };
