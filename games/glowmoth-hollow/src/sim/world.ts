// The level as a tile map, plus the queries the rules need. Built once from content; the
// map never changes during play.
import { TileMap, tileAt, tileMap } from '@rosie-engine/render2d';
import { LEVEL } from '../content/level.js';

const TILE = 8;
// Tile numbers (as in content/art TILES).
const MOSS = 1,
  ROCK = 2,
  BRICK = 3,
  SPIKES = 4;

function buildMap(): TileMap {
  const { width, height } = LEVEL;
  const map = tileMap(width, height);
  const set = (x: number, y: number, t: number) => {
    map.tiles[y * width + x] = t;
  };
  for (let x = 0; x < width; x++) {
    set(x, 0, ROCK);
    set(x, 1, ROCK);
  }
  for (const [x0, x1, top] of LEVEL.ground)
    for (let x = x0!; x <= x1!; x++)
      for (let y = top!; y < height; y++) set(x, y, y === top ? MOSS : ROCK);
  for (const [x, y, w, h] of LEVEL.blocks)
    for (let dy = 0; dy < h!; dy++) for (let dx = 0; dx < w!; dx++) set(x! + dx, y! + dy, BRICK);
  for (const [x0, x1, y] of LEVEL.spikes) for (let x = x0!; x <= x1!; x++) set(x, y!, SPIKES);
  return map;
}

const MAP = buildMap();
const WORLD_W = LEVEL.width * TILE,
  WORLD_H = LEVEL.height * TILE;

const solidAt = (tx: number, ty: number): boolean => {
  if (tx < 0 || tx >= LEVEL.width) return true; // the hollow's side walls
  const t = tileAt(MAP, tx, ty);
  return t === MOSS || t === ROCK || t === BRICK;
};

// Whether any tile under the pixel box (x, y, w, h) passes the test.
function boxTouches(
  x: number,
  y: number,
  w: number,
  h: number,
  test: (tx: number, ty: number) => boolean,
): boolean {
  const tx0 = Math.floor(x / TILE),
    tx1 = Math.floor((x + w - 1) / TILE),
    ty0 = Math.floor(y / TILE),
    ty1 = Math.floor((y + h - 1) / TILE);
  for (let ty = ty0; ty <= ty1; ty++)
    for (let tx = tx0; tx <= tx1; tx++) if (test(tx, ty)) return true;
  return false;
}

const solidBox = (x: number, y: number, w: number, h: number) => boxTouches(x, y, w, h, solidAt);
// Spikes hurt in the lower five rows of their tile.
const spikeBox = (x: number, y: number, w: number, h: number) =>
  boxTouches(x, y, w, h, (tx, ty) => tileAt(MAP, tx, ty) === SPIKES && y + h > ty * TILE + 3);

const overlap = (
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
) => ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;

export { TILE, MAP, WORLD_W, WORLD_H, solidAt, solidBox, spikeBox, overlap };
