// Bigger picture demo: one original side-scrolling scene on a NesConsole whose size can be
// switched between the NES 256x240 and anything up to PPU_MAX_WIDTH x PPU_MAX_HEIGHT. The
// level is taller than 240 lines, so the camera follows the wanderer up and down too; it
// streams 16-pixel columns into the scroll plane (1024 wide past 432) as the camera moves.
// Sprites use the extra X and Y bits. All graphics are original and drawn below as text.
import {
  NesConsole,
  PPU_HEIGHT,
  PPU_MAX_HEIGHT,
  PPU_MAX_WIDTH,
  PPU_MIN_HEIGHT,
  PPU_MIN_WIDTH,
  SpriteList,
  TileLayer,
} from '@rosie-engine/nes';
import { ConsoleCanvas, pictureSizeFor } from '@rosie-engine/web';

// ---- palette and art -----------------------------------------------------------------
const HEX =
  '7C7C7C 0000FC 0000BC 4428BC 940084 A80020 A81000 881400 503000 007800 006800 005800 004058 000000 000000 000000 ' +
  'BCBCBC 0078F8 0058F8 6844FC D800CC E40058 F83800 E45C10 AC7C00 00B800 00A800 00A844 008888 000000 000000 000000 ' +
  'F8F8F8 3CBCFC 6888FC 9878F8 F878F8 F85898 F87858 FCA044 F8B800 B8F818 58D854 58F898 00E8D8 787878 000000 000000 ' +
  'FCFCFC A4E4FC B8B8F8 D8B8F8 F8B8F8 F8A4C0 F0D0B0 FCE0A8 F8D878 D8F878 B8F8B8 B8F8D8 00FCFC F8D8F8 000000 000000';
const SYSTEM: number[][] = HEX.split(' ').map((h) => {
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
});

const BACKDROP = 0x21;
const BG_PALETTES = [
  [0x07, 0x17, 0x2a], // 0 ground: dark soil, soil, grass
  [0x0f, 0x27, 0x38], // 1 crates
  [0x30, 0x31, 0x21], // 2 clouds
  [0x0a, 0x1a, 0x2a], // 3 hills
];
const SPRITE_PALETTES = [
  [0x0f, 0x16, 0x37], // 0 the wanderer: outline, red hood, skin
  [0x0f, 0x1a, 0x3a], // 1 slimes
  [0x1c, 0x2c, 0x30], // 2 gems
];

// '.' or '0' = colour 0, '1'..'3' = colours 1..3. Rows shorter than the art are padded.
function art(rows: string[], width: number): number[][] {
  return rows.map((r) =>
    Array.from({ length: width }, (_, x) => {
      const c = r[x] ?? '.';
      return c === '.' ? 0 : Number(c) || 0;
    }),
  );
}
// Cuts art into 8x8 tiles, row by row, as NES 2bpp (16 bytes each).
function tiles(rows: string[], w: number, h: number): Uint8Array[] {
  const px = art(rows, w);
  const out: Uint8Array[] = [];
  for (let ty = 0; ty < h / 8; ty++)
    for (let tx = 0; tx < w / 8; tx++) {
      const t = new Uint8Array(16);
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) {
          const c = px[ty * 8 + y]?.[tx * 8 + x] ?? 0;
          if (c & 1) t[y]! |= 0x80 >> x;
          if (c & 2) t[y + 8]! |= 0x80 >> x;
        }
      out.push(t);
    }
  return out;
}

const GRASS = tiles(
  [
    '3333333333333333',
    '3333333333333333',
    '3333333333333333',
    '1333133333331333',
    '2133213313332133',
    '2213221213122213',
    '2221222121222221',
    '2222222222222222',
    '2222222212222222',
    '2222222222222222',
    '2212222222222212',
    '2222222222222222',
    '2222222222212222',
    '2222212222222222',
    '2222222222222222',
    '2222222222222222',
  ],
  16,
  16,
);
const DIRT = tiles(
  [
    '2222222222222222',
    '2222222212222222',
    '2222222222222222',
    '2212222222222212',
    '2222222222222222',
    '2222222222212222',
    '2222212222222222',
    '2222222222222222',
    '2222222222222222',
    '2222222212222222',
    '2222222222222222',
    '2212222222222222',
    '2222222222221222',
    '2222222222222222',
    '2222122222222222',
    '2222222222222222',
  ],
  16,
  16,
);
const CRATE = tiles(
  [
    '1111111111111111',
    '1333333333333331',
    '1322222222222231',
    '1321222222221231',
    '1322122222212231',
    '1322212222122231',
    '1322221221222231',
    '1322222112222231',
    '1322222112222231',
    '1322221221222231',
    '1322212222122231',
    '1322122222212231',
    '1321222222221231',
    '1322222222222231',
    '1333333333333331',
    '1111111111111111',
  ],
  16,
  16,
);
const CLOUD = tiles(
  [
    '................................',
    '...........1111.................',
    '.........11111111....111........',
    '........1111111111..11111.......',
    '.....1111111111111111111111.....',
    '....111111111111111111111111....',
    '...11111111111111111111111111...',
    '..1111111111111111111111111111..',
    '..1111111111111111111111111111..',
    '.111111111111111111111111111111.',
    '.111111111111111111111111111111.',
    '.122111111111111111111111111221.',
    '..2222111111111111111111112222..',
    '...22222222111111111122222222...',
    '.....222222222222222222222......',
    '................................',
  ],
  32,
  16,
);
const HILL = tiles(
  [
    '............11111111............',
    '.........111222222221111........',
    '.......1122222222222222211......',
    '.....11222222222322222222211....',
    '....1222223222222222222222221...',
    '...122222222222222223222222221..',
    '..12222222222222222222222222221.',
    '..12222222222322222222222222221.',
    '.1222222222222222222222232222221',
    '.1222322222222222222222222222221',
    '12222222222222222222222222222221',
    '12222222222222232222222222222221',
    '12222222322222222222222222232221',
    '12222222222222222222222222222221',
    '12222222222222222223222222222221',
    '12222222222222222222222222222221',
  ],
  32,
  16,
);

const WANDERER_A = [
  '.....111111.....',
  '....12222221....',
  '...1222222221...',
  '...1223333221...',
  '...1231331321...',
  '...1233333321...',
  '....11333311....',
  '...1222222221...',
  '..122212212221..',
  '..131222222131..',
  '..131222222131..',
  '...1222222221...',
  '....12211221....',
  '....1221.1221...',
  '...11111.11111..',
  '................',
];
const WANDERER_B = [
  ...WANDERER_A.slice(0, 12),
  '....12222221....',
  '.....122221.....',
  '.....111111.....',
  '................',
];
const SLIME_A = [
  '................',
  '................',
  '................',
  '................',
  '......1111......',
  '....11222211....',
  '...1223322221...',
  '..122332222221..',
  '..122222222221..',
  '.12212222122221.',
  '.12212222122221.',
  '.12222222222221.',
  '.12222222222221.',
  '..122222222221..',
  '...1111111111...',
  '................',
];
const SLIME_B = [
  '................',
  '................',
  '................',
  '................',
  '................',
  '................',
  '.....111111.....',
  '...1122332211...',
  '..122332222221..',
  '.12212222122221.',
  '.12212222122221.',
  '1222222222222221',
  '1222222222222221',
  '.12222222222221.',
  '..111111111111..',
  '................',
];
const GEM = [
  '...33...',
  '..3113..',
  '.311213.',
  '31112113',
  '31111113',
  '.311113.',
  '..3113..',
  '...33...',
];
const GEM_B = ['...3....', '..313...', '..3123..', '.31113..', '.31113..', '..313...', '...3....'];

// Background tile numbers.
const T = { blank: 0, grass: 1, dirt: 5, crate: 9, cloud: 13, hill: 21 };
// Sprite tile numbers (pattern table 1).
const S = { wandererA: 0, wandererB: 4, slimeA: 8, slimeB: 12, gem: 16, gemB: 17 };

function loadChr(nes: NesConsole) {
  const chr = nes.ppu.chr;
  const put = (table: number, first: number, list: Uint8Array[]) =>
    list.forEach((t, i) => chr.set(t, table * 4096 + (first + i) * 16));
  put(0, T.grass, GRASS);
  put(0, T.dirt, DIRT);
  put(0, T.crate, CRATE);
  put(0, T.cloud, CLOUD);
  put(0, T.hill, HILL);
  put(1, S.wandererA, tiles(WANDERER_A, 16, 16));
  put(1, S.wandererB, tiles(WANDERER_B, 16, 16));
  put(1, S.slimeA, tiles(SLIME_A, 16, 16));
  put(1, S.slimeB, tiles(SLIME_B, 16, 16));
  put(1, S.gem, tiles(GEM, 8, 8));
  put(1, S.gemB, tiles(GEM_B, 8, 8));
  nes.ppu.control.spriteTable = 1;
  nes.ppu.write(0x3f00, [
    BACKDROP,
    ...BG_PALETTES.flatMap((p, i) => (i ? [BACKDROP, ...p] : p)),
    BACKDROP,
    ...SPRITE_PALETTES.flatMap((p, i) => (i ? [BACKDROP, ...p] : p)),
  ]);
  // Sprites cannot move partly past the left edge (X is unsigned), so hide that column,
  // as many NES games did.
  nes.ppu.mask.spritesLeft = false;
}

// ---- level ---------------------------------------------------------------------------
// The world is a grid of 16x16 metatiles, 26 rows high (416 pixels, inside the 480-line
// plane): the ground sits near the bottom and towers of platforms climb into the sky.
const ROWS = 26;
// Rows above the original 15-row layout.
const SKY = ROWS - 15;
const COLS = 180;
const M = { air: 0, grass: 1, dirt: 2, crate: 3, cloudL: 4, cloudR: 5, hillL: 6, hillR: 7 };
const SOLID = new Set([M.grass, M.dirt, M.crate]);
const META: Record<number, { tile: number; pal: number; tiles?: number[] }> = {
  [M.grass]: { tile: T.grass, pal: 0 },
  [M.dirt]: { tile: T.dirt, pal: 0 },
  [M.crate]: { tile: T.crate, pal: 1 },
  // 32-wide art is cut into tiles 0-3 (top row) and 4-7 (bottom row).
  [M.cloudL]: { tile: T.cloud, pal: 2, tiles: [0, 1, 4, 5] },
  [M.cloudR]: { tile: T.cloud, pal: 2, tiles: [2, 3, 6, 7] },
  [M.hillL]: { tile: T.hill, pal: 3, tiles: [0, 1, 4, 5] },
  [M.hillR]: { tile: T.hill, pal: 3, tiles: [2, 3, 6, 7] },
};

let seed = 7;
const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

const world: number[][] = Array.from({ length: ROWS }, () => new Array<number>(COLS).fill(M.air));
type Gem = { x: number; y: number; taken: boolean };
type Slime = { x: number; y: number; min: number; max: number; dir: number };
const gems: Gem[] = [];
const slimes: Slime[] = [];
{
  let ground = SKY + 12;
  for (let c = 0; c < COLS; c++) {
    if (c > 8 && c % 6 === 0 && rand() < 0.5)
      ground = Math.max(SKY + 10, Math.min(SKY + 12, ground + (rand() < 0.5 ? -1 : 1)));
    world[ground]![c] = M.grass;
    for (let r = ground + 1; r < ROWS; r++) world[r]![c] = M.dirt;
  }
  const groundAt = (c: number) => world.findIndex((row) => row[c] === M.grass);
  for (let c = 10; c < COLS - 14; c += 5 + Math.floor(rand() * 6)) {
    const g = groundAt(c);
    const kind = rand();
    if (kind > 0.82) {
      // A tower: a crate stack, then three floating platforms, each three rows higher,
      // with gems on the top one. Only a tall picture shows all of it at once.
      world[g - 1]![c] = M.crate;
      world[g - 2]![c] = M.crate;
      for (let k = 1; k <= 3; k++) {
        const r = g - 2 - k * 3;
        for (let i = 0; i < 3; i++) world[r]![c + k * 3 - 1 + i] = M.crate;
        if (k === 3)
          for (let i = 0; i < 3; i++)
            gems.push({ x: (c + 8 + i) * 16 + 4, y: (r - 1) * 16 + 4, taken: false });
      }
      c += 10;
    } else if (kind < 0.4) {
      // A floating row of crates with gems on top.
      const len = 2 + Math.floor(rand() * 3),
        r = g - 4;
      for (let i = 0; i < len; i++) {
        world[r]![c + i] = M.crate;
        gems.push({ x: (c + i) * 16 + 4, y: (r - 1) * 16 + 4, taken: false });
      }
    } else if (kind < 0.65) {
      // A stack of crates.
      const h = 1 + Math.floor(rand() * 2);
      for (let i = 1; i <= h; i++) world[g - i]![c] = M.crate;
      gems.push({ x: c * 16 + 4, y: (g - h - 2) * 16 + 4, taken: false });
    } else {
      // A slime patrolling a flat stretch, and a gem arc.
      let a = c,
        b = c;
      while (a > 0 && groundAt(a - 1) === g && world[g - 1]![a - 1] === M.air && c - a < 5) a--;
      while (b < COLS - 1 && groundAt(b + 1) === g && world[g - 1]![b + 1] === M.air && b - c < 5)
        b++;
      slimes.push({
        x: c * 16,
        y: (g - 1) * 16,
        min: a * 16,
        max: b * 16,
        dir: rand() < 0.5 ? -1 : 1,
      });
      for (let i = -1; i <= 1; i++)
        gems.push({ x: (c + i) * 16 + 4, y: (g - 3 - (i ? 0 : 1)) * 16, taken: false });
    }
  }
  // Scenery behind: hills on the ground and clouds in the sky, only over empty cells.
  for (let c = 2; c < COLS - 2; c += 4 + Math.floor(rand() * 5)) {
    const g = groundAt(c);
    if (groundAt(c + 1) === g && world[g - 1]![c] === M.air && world[g - 1]![c + 1] === M.air) {
      world[g - 1]![c] = M.hillL;
      world[g - 1]![c + 1] = M.hillR;
    }
  }
  for (let c = 1; c < COLS - 2; c += 5 + Math.floor(rand() * 6)) {
    const r = 1 + Math.floor(rand() * (SKY + 4));
    if (world[r]![c] === M.air && world[r]![c + 1] === M.air) {
      world[r]![c] = M.cloudL;
      world[r]![c + 1] = M.cloudR;
    }
  }
}
const WORLD_W = COLS * 16;
const WORLD_H = ROWS * 16;
const START = { x: 40, y: (SKY + 9) * 16 };
const solidAt = (px: number, py: number) => {
  const c = Math.floor(px / 16),
    r = Math.floor(py / 16);
  if (c < 0 || c >= COLS) return true;
  if (r < 0 || r >= ROWS) return false;
  return SOLID.has(world[r]![c]!);
};

// ---- console and streaming ------------------------------------------------------------
let nes: NesConsole;
let layer: TileLayer;
// Which world metatile column each of the plane's metatile columns holds (32 on the
// 512-wide plane, 64 on the 1024-wide plane of pictures wider than 432).
let planeCols: Int32Array;

let sprites = new SpriteList();

function makeConsole(width: number, height: number) {
  nes = new NesConsole(SYSTEM, 'vertical', { width, height });
  // Sprites may start on any line of the taller picture.
  sprites = new SpriteList({ visible: { top: 0, bottom: height - 1 } });
  // More picture, more room per line: scale the hardware's 8 sprites per line with width.
  nes.spriteLimit = Math.round((8 * width) / 256);
  layer = new TileLayer(nes.ppu);
  planeCols = new Int32Array(nes.ppu.planeWidth / 16).fill(-1);
  loadChr(nes);
}

function writeColumn(c: number) {
  const slot = ((c % planeCols.length) + planeCols.length) % planeCols.length;
  if (planeCols[slot] === c) return;
  planeCols[slot] = c;
  for (let r = 0; r < ROWS; r++) {
    const m = c >= 0 && c < COLS ? world[r]![c]! : M.air;
    const meta = META[m];
    const tx = slot * 2,
      ty = r * 2;
    if (!meta) {
      layer.fill(tx, ty, 2, 2, T.blank);
      continue;
    }
    const t = meta.tiles ?? [0, 1, 2, 3];
    layer.set(tx, ty, meta.tile + t[0]!);
    layer.set(tx + 1, ty, meta.tile + t[1]!);
    layer.set(tx, ty + 1, meta.tile + t[2]!);
    layer.set(tx + 1, ty + 1, meta.tile + t[3]!);
    layer.setPalette(tx, ty, meta.pal);
  }
}

// ---- play -----------------------------------------------------------------------------
const player = { ...START, vx: 0, vy: 0, ground: false, face: 1, step: 0 };
let camX = 0,
  camY = 0;
let frame = 0;
let score = 0;
const keys = new Set<string>();

function moveX(dx: number) {
  player.x += dx;
  const top = player.y + 2,
    bottom = player.y + 15;
  const edge = dx > 0 ? player.x + 13 : player.x + 2;
  if (solidAt(edge, top) || solidAt(edge, bottom)) {
    player.x = dx > 0 ? Math.floor(edge / 16) * 16 - 14 : Math.floor(edge / 16) * 16 + 16 - 2;
    player.vx = 0;
  }
  player.x = Math.max(0, Math.min(WORLD_W - 16, player.x));
}
function moveY(dy: number) {
  player.y += dy;
  player.ground = false;
  const l = player.x + 3,
    r = player.x + 12;
  if (dy > 0 && (solidAt(l, player.y + 16) || solidAt(r, player.y + 16))) {
    player.y = Math.floor((player.y + 16) / 16) * 16 - 16;
    player.vy = 0;
    player.ground = true;
  } else if (dy < 0 && (solidAt(l, player.y) || solidAt(r, player.y))) {
    player.y = Math.floor(player.y / 16) * 16 + 16;
    player.vy = 0;
  }
  if (player.y > WORLD_H + 20) Object.assign(player, { ...START, vx: 0, vy: 0 });
}

function step() {
  frame++;
  const left = keys.has('ArrowLeft') || keys.has('KeyA'),
    right = keys.has('ArrowRight') || keys.has('KeyD'),
    jump = keys.has('Space') || keys.has('KeyZ') || keys.has('ArrowUp') || keys.has('KeyW');
  const want = (right ? 1 : 0) - (left ? 1 : 0);
  if (want) player.face = want;
  player.vx += want * 0.25;
  if (!want) player.vx *= 0.8;
  player.vx = Math.max(-2, Math.min(2, player.vx));
  if (jump && player.ground) player.vy = -5.8;
  if (!jump && player.vy < -2) player.vy = -2;
  player.vy = Math.min(5, player.vy + 0.28);
  moveX(player.vx);
  moveY(player.vy);
  if (Math.abs(player.vx) > 0.3 && player.ground) player.step++;

  for (const s of slimes) {
    if (frame % 2) continue;
    s.x += s.dir;
    if (s.x <= s.min || s.x >= s.max) s.dir = -s.dir;
  }
  for (const g of gems)
    if (
      !g.taken &&
      Math.abs(g.x + 4 - (player.x + 8)) < 10 &&
      Math.abs(g.y + 4 - (player.y + 8)) < 12
    ) {
      g.taken = true;
      score++;
    }
}

// Camera for a given picture size: the wanderer sits 40% from the left edge and a little
// below the middle, and the view stays inside the world.
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const cameraFor = (width: number, height: number) => ({
  x: Math.round(clamp(player.x + 8 - width * 0.4, 0, WORLD_W - width)),
  y: Math.round(clamp(player.y + 8 - height * 0.55, 0, WORLD_H - height)),
});

function present() {
  const width = nes.width,
    height = nes.height;
  ({ x: camX, y: camY } = cameraFor(width, height));
  const first = Math.floor(camX / 16) - 1,
    last = Math.floor((camX + width) / 16) + 1;
  for (let c = first; c <= last; c++) writeColumn(c);
  nes.ppu.setScroll(camX, camY);

  sprites.clear();
  const add = (x: number, y: number, tile: number, palette: number, flipX = false) => {
    // Skip parts off the picture: a negative X would wrap to the right edge.
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    sprites.add(x, y, tile, { palette, flipX });
  };
  const add16 = (x: number, y: number, tile: number, palette: number, flipX: boolean) => {
    const sx = Math.round(x - camX),
      sy = Math.round(y - camY);
    const [l, r] = flipX ? [1, 0] : [0, 1];
    add(sx, sy, tile + l, palette, flipX);
    add(sx + 8, sy, tile + r, palette, flipX);
    add(sx, sy + 8, tile + 2 + l, palette, flipX);
    add(sx + 8, sy + 8, tile + 2 + r, palette, flipX);
  };
  const walk = player.ground && Math.abs(player.vx) > 0.3 ? (player.step >> 3) & 1 : 0;
  add16(player.x, player.y, walk ? S.wandererB : S.wandererA, 0, player.face < 0);
  for (const s of slimes) add16(s.x, s.y, (frame >> 4) & 1 ? S.slimeB : S.slimeA, 1, s.dir < 0);
  for (const g of gems)
    if (!g.taken) {
      const bob = Math.round(Math.sin((frame + g.x) / 12) * 2);
      add(Math.round(g.x - camX), g.y - camY + bob, (frame >> 3) % 4 === 3 ? S.gemB : S.gem, 2);
    }
  sprites.commit(nes.ppu);
}

// ---- page -------------------------------------------------------------------------------
const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const canvas = $<HTMLCanvasElement>('screen');
const stage = $('stage');
const frameBox = $('frame');
const ghost = $('ghost');
const slider = $<HTMLInputElement>('width');
const hslider = $<HTMLInputElement>('height');
const info = $('info');
const outline = $<HTMLInputElement>('outline');
const screen = new ConsoleCanvas(canvas.getContext('2d')!);
type Mode = 'nes' | 'fit' | 'manual';
let mode: Mode = 'fit';
let scale = 1;

const LIMITS = {
  minWidth: PPU_MIN_WIDTH,
  maxWidth: PPU_MAX_WIDTH,
  minHeight: PPU_MIN_HEIGHT,
  maxHeight: PPU_MAX_HEIGHT,
};
function chooseSize(): { width: number; height: number } {
  if (mode === 'nes') return { width: PPU_MIN_WIDTH, height: PPU_HEIGHT };
  if (mode === 'manual') return { width: Number(slider.value), height: Number(hslider.value) };
  // The largest pixel scale at which a 256x240 picture still fits, then as much picture as
  // the stage holds at that scale.
  const w = stage.clientWidth,
    h = stage.clientHeight;
  const s = Math.max(1, Math.floor(Math.min(w / PPU_MIN_WIDTH, h / PPU_HEIGHT)));
  return pictureSizeFor(w, h, s, LIMITS);
}
function layout() {
  const { width, height } = chooseSize();
  if (!nes || nes.width !== width || nes.height !== height) {
    makeConsole(width, height);
    canvas.width = width;
    canvas.height = height;
  }
  slider.value = String(width);
  hslider.value = String(height);
  $('val').textContent = String(width);
  $('hval').textContent = String(height);
  // Integer scale keeps every pixel the same size; fractional only if the stage is tiny.
  const fit = Math.min(stage.clientWidth / width, stage.clientHeight / height);
  scale = fit >= 1 ? Math.floor(fit) : fit;
  frameBox.style.width = `${width * scale}px`;
  frameBox.style.height = `${height * scale}px`;
  document
    .querySelectorAll<HTMLButtonElement>('[data-mode]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
}

document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) =>
  b.addEventListener('click', () => {
    mode = b.dataset.mode as Mode;
    layout();
  }),
);
slider.min = String(PPU_MIN_WIDTH);
slider.max = String(PPU_MAX_WIDTH);
hslider.min = String(PPU_MIN_HEIGHT);
hslider.max = String(PPU_MAX_HEIGHT);
for (const el of [slider, hslider])
  el.addEventListener('input', () => {
    mode = 'manual';
    layout();
  });
new ResizeObserver(() => layout()).observe(stage);
const GAME_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'Space',
  'KeyA',
  'KeyD',
  'KeyW',
  'KeyZ',
]);
addEventListener('keydown', (e) => {
  if (!GAME_KEYS.has(e.code)) return;
  keys.add(e.code);
  e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
// Touch / mouse buttons.
document.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((b) => {
  const k = b.dataset.key!;
  const down = (e: Event) => (e.preventDefault(), keys.add(k));
  const up = () => keys.delete(k);
  b.addEventListener('pointerdown', down);
  b.addEventListener('pointerup', up);
  b.addEventListener('pointerleave', up);
  b.addEventListener('pointercancel', up);
});

layout();
let last = performance.now(),
  acc = 0;
function tick(now: number) {
  acc = Math.min(acc + (now - last), 100);
  last = now;
  while (acc >= 1000 / 60) {
    step();
    acc -= 1000 / 60;
  }
  present();
  screen.draw(nes);
  // Where a 256x240 NES picture would be, with its own camera.
  const show = outline.checked && (nes.width > PPU_MIN_WIDTH || nes.height > PPU_HEIGHT);
  ghost.hidden = !show;
  if (show) {
    const nesCam = cameraFor(PPU_MIN_WIDTH, PPU_HEIGHT);
    ghost.style.left = `${(nesCam.x - camX) * scale}px`;
    ghost.style.top = `${(nesCam.y - camY) * scale}px`;
    ghost.style.width = `${PPU_MIN_WIDTH * scale}px`;
    ghost.style.height = `${PPU_HEIGHT * scale}px`;
  }
  const area = (nes.width * nes.height) / (PPU_MIN_WIDTH * PPU_HEIGHT);
  info.textContent =
    `Picture ${nes.width}x${nes.height} (${area.toFixed(2)}x the area of NES 256x240) - ` +
    `scale ${scale.toFixed(scale % 1 ? 2 : 0)}x - sprites per line ${nes.spriteLimit} - ` +
    `gems ${score}/${gems.length}`;
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
