// The tower, generated from a seed. Pure functions of (seed, row): nothing here is game
// state, so the same seed always builds the same tower and replays stay exact.
//
// World units: pixels, y grows downward, so climbing means y goes negative.
// Platform row p (p = 0 is the floor) has its top edge at y = -p * PLATFORM_GAP.
import { LruCache } from '@rosie-engine/core';
import { TOWER } from '../content/tuning.js';

const { tile: TILE, columns: COLUMNS, wallLeft: WALL_LEFT, wallRight: WALL_RIGHT } = TOWER;
const PLATFORM_GAP = TOWER.rowsPerPlatform * TILE;

const enum Ledge {
  Empty = 0,
  Left = 1,
  Mid = 2,
  Right = 3,
}

// 32-bit integer hash (deterministic on every engine; no floating point).
function mix(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}

// Where the guaranteed ledge of each platform row starts. Control points are linearly
// interpolated, so neighbouring rows are at most controlRange / controlEvery columns apart.
function controlPoint(seed: number, k: number) {
  return TOWER.controlMin + (mix(seed, k * 7919 + 1) % TOWER.controlRange);
}
function anchorColumn(seed: number, p: number): number {
  const k = Math.floor(p / TOWER.controlEvery),
    a = controlPoint(seed, k),
    b = controlPoint(seed, k + 1);
  return a + Math.trunc(((b - a) * (p % TOWER.controlEvery)) / TOWER.controlEvery);
}
function mainLedgeWidth(p: number): number {
  return TOWER.mainWidth.find(([below]) => p < below)![1];
}
function extraLedges(seed: number, p: number): number {
  const step = TOWER.extras.find(([below]) => p < below);
  return step ? step[1] : mix(seed, p * 3 + 2) & 1;
}

function place(row: Uint8Array, start: number, width: number): boolean {
  const end = start + width - 1;
  if (start < WALL_LEFT || end > WALL_RIGHT) return false;
  for (let c = start - 1; c <= end + 1; c++) if (row[c]) return false;
  for (let c = start; c <= end; c++)
    row[c] = c === start ? Ledge.Left : c === end ? Ledge.Right : Ledge.Mid;
  return true;
}

// Ledge codes for platform row p; p = 0 is the full-width floor. Not cached.
function buildPlatformRow(seed: number, p: number): Uint8Array {
  const row = new Uint8Array(COLUMNS);
  if (p <= 0) place(row, WALL_LEFT, WALL_RIGHT - WALL_LEFT + 1);
  else {
    const w = mainLedgeWidth(p);
    place(row, Math.min(anchorColumn(seed, p), WALL_RIGHT - w + 1), w);
    for (let i = 0, n = extraLedges(seed, p); i < n; i++) {
      const h = mix(seed, p * 31 + i + 100);
      place(
        row,
        WALL_LEFT + (h % TOWER.extraStartRange),
        TOWER.extraMinWidth + ((h >>> 8) % TOWER.extraWidthRange),
      );
    }
  }
  return row;
}

// A tower reader with its own cache. Each game instance owns one, so there is no shared
// module state; the cache holds derived data only and never affects results.
type Tower = {
  platformRow(seed: number, p: number): Uint8Array;
  // Ledge code under a world tile row and column.
  ledgeAt(seed: number, tileRow: number, col: number): Ledge;
};
function createTower(cacheRows = TOWER.cacheRows): Tower {
  const cache = new LruCache<string, Uint8Array>(cacheRows);
  const platformRow = (seed: number, p: number) => {
    const key = `${seed}:${p}`;
    let row = cache.get(key);
    if (!row) cache.set(key, (row = buildPlatformRow(seed, p)));
    return row;
  };
  return {
    platformRow,
    ledgeAt(seed, tileRow, col) {
      if (tileRow > 0 || -tileRow % TOWER.rowsPerPlatform !== 0) return Ledge.Empty;
      return (platformRow(seed, -tileRow / TOWER.rowsPerPlatform)[col] ?? Ledge.Empty) as Ledge;
    },
  };
}

export {
  TILE,
  COLUMNS,
  WALL_LEFT,
  WALL_RIGHT,
  PLATFORM_GAP,
  Ledge,
  Tower,
  mix,
  anchorColumn,
  mainLedgeWidth,
  buildPlatformRow,
  createTower,
};
