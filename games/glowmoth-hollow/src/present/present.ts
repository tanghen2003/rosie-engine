// State → render2d Stage. Reads the state only; every picture comes from content/.
import {
  BitmapFont,
  Image2d,
  ImageFrame,
  Stage,
  TileMap,
  Tileset,
  rgba,
  tileMap,
  tileset,
} from '@rosie-engine/render2d';
import { NES_COLORS } from '@rosie-engine/nes/render2d';
import { BACK_TILES, BEETLE, DOOR, KEY, LANTERN, MOTH, SEED, TILES } from '../content/art.js';
import { FONT_ROWS } from '../content/font.js';
import { LEVEL } from '../content/level.js';
import { GameEvent, HERO_H, State, groundRow } from '../sim/state.js';
import { MAP, TILE } from '../sim/world.js';

const nes = (i: number) => NES_COLORS[i]!;
const BACKDROP = nes(0x0c);
const INK = nes(0x30),
  SHADOW = nes(0x0f),
  GOLD = nes(0x28),
  PALE = nes(0x31);

// Pixel art rows → an image (see content/art).
function picture(rows: readonly string[]): Image2d {
  const img = new Image2d(rows[0]!.length, rows.length);
  rows.forEach((row, y) => {
    if (row.length !== img.width)
      throw new RangeError(`art row ${y} is ${row.length} wide, not ${img.width}`);
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]!;
      if (ch === '.') continue;
      const i = KEY[ch];
      if (i === undefined) throw new RangeError(`art colour "${ch}" is not in KEY`);
      img.set(x, y, nes(i));
    }
  });
  return img;
}
// Several same-sized pictures side by side, as one image of frames.
function strip(list: readonly (readonly string[])[]): Image2d {
  return picture(list[0]!.map((_, y) => list.map((rows) => rows[y]!).join('')));
}

type Art = {
  moth: ImageFrame[];
  beetle: ImageFrame[];
  seed: ImageFrame[];
  lantern: ImageFrame[];
  door: ImageFrame;
  tiles: Tileset;
  back: Tileset;
  far: TileMap;
  near: TileMap;
  font: BitmapFont;
};

const FONT_CHARS = Object.keys(FONT_ROWS).join('');

function makeArt(): Art {
  const font = new Image2d(FONT_CHARS.length * 6, 8);
  [...FONT_CHARS].forEach((ch, i) =>
    FONT_ROWS[ch]!.forEach((bits, y) => {
      // Pure white, so a tint gives exactly the tint's colour.
      for (let x = 0; x < 5; x++) if (bits & (16 >> x)) font.set(i * 6 + x, y, rgba(255, 255, 255));
    }),
  );
  // Far layer: violet crystals standing in the dark, 40 columns, repeating sideways.
  const far = tileMap(40, 30);
  const crystal = (col: number, top: number) => {
    far.tiles[top * 40 + col] = 1;
    for (let y = top + 1; y < 30; y++) far.tiles[y * 40 + col] = 2;
  };
  [
    [2, 22],
    [3, 23],
    [9, 21],
    [15, 23],
    [16, 21],
    [17, 23],
    [24, 20],
    [31, 23],
    [32, 22],
    [37, 23],
  ].forEach(([c, t]) => crystal(c!, t!));
  // Near layer: stalactites hanging from the ceiling, 24 columns.
  const near = tileMap(24, 30);
  [1, 5, 6, 11, 14, 19, 22].forEach((c, i) => {
    const long = i % 3 === 0 ? 2 : 1;
    for (let k = 0; k < long; k++) near.tiles[(2 + k) * 24 + c] = 3;
    near.tiles[(2 + long) * 24 + c] = 4;
  });
  return {
    moth: strip(MOTH).frames(16, 16),
    beetle: strip(BEETLE).frames(16, 8),
    seed: strip(SEED).frames(8, 8),
    lantern: strip(LANTERN).frames(8, 16),
    door: picture(DOOR).frame(),
    tiles: tileset(strip(TILES), TILE),
    back: tileset(strip(BACK_TILES), TILE),
    far,
    near,
    font: new BitmapFont(font, { width: 6, height: 8, chars: FONT_CHARS }),
  };
}

let art: Art | null = null;
const getArt = () => (art ??= makeArt());

// Text with a one-pixel shadow; `scale` 2 draws each glyph twice the size.
function say(
  stage: Stage,
  a: Art,
  text: string,
  x: number,
  y: number,
  color = INK,
  scale = 1,
): void {
  if (scale === 1) {
    stage.text(a.font, text, x + 1, y + 1, { tint: SHADOW, layer: 20 });
    stage.text(a.font, text, x, y, { tint: color, layer: 21 });
    return;
  }
  // Stage.text has no scale: draw the glyphs one by one. An image scales about its centre,
  // so each 6x8 glyph is placed half its growth to the right and down.
  [...text].forEach((ch, i) => {
    const g = a.font.glyph(ch);
    if (!g) return;
    const gx = x + i * 6 * scale + 3 * (scale - 1),
      gy = y + 4 * (scale - 1);
    stage.image(g, gx + scale, gy + scale, {
      scale: 256 * scale,
      tint: SHADOW,
      layer: 20,
      sprite: false,
    });
    stage.image(g, gx, gy, { scale: 256 * scale, tint: color, layer: 21, sprite: false });
  });
}
const centre = (text: string, scale = 1) => 128 - ((text.length * 6 * scale) >> 1);

// m:ss.cc from frames at 60 per second.
function clock(frames: number): string {
  const cs = Math.floor(((frames % 60) * 100) / 60),
    s = Math.floor(frames / 60);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function world(stage: Stage, s: State, a: Art): void {
  const cam = s.camera;
  stage.view(cam.x, cam.y);
  stage.tilemap(a.back, a.far, { parallax: 48, wrap: 'x', layer: 0 });
  stage.tilemap(a.back, a.near, { parallax: 128, wrap: 'x', layer: 1 });
  stage.tilemap(a.tiles, MAP, { wrap: false, layer: 2 });
  const [dc, dr] = LEVEL.door;
  stage.image(a.door, dc! * TILE, dr! * TILE - 24, { layer: 3 });
  LEVEL.checkpoints.forEach((col, i) => {
    const x = col * TILE,
      y = groundRow(col) * TILE - 16;
    if (stage.visible(x, y, 8, 16))
      stage.image(a.lantern[i <= s.checkpoint ? 1 : 0]!, x, y, { layer: 3 });
  });
  const bob = (s.t >> 4) & 1;
  LEVEL.seeds.forEach(([col, row], i) => {
    const x = col! * TILE,
      y = row! * TILE - bob;
    if (!s.seeds[i] && stage.visible(x, y, 8, 8))
      stage.image(a.seed[(s.t >> 3) & 1]!, x, y, { layer: 3 });
  });
  for (const b of s.beetles) {
    if (!b.alive && b.squash === 0) continue;
    const x = (b.x >> 4) - 1,
      y = b.y >> 4;
    if (!stage.visible(x, y, 16, 8)) continue;
    const f = b.alive ? (s.time >> 3) & 1 : 2;
    stage.image(a.beetle[f]!, x, y, { flipX: b.dir > 0, layer: 4 });
  }
  const h = s.hero;
  if (h.dead && (h.dead >> 2) & 1) return; // flickers while it falls
  const frame = h.dead
    ? 2
    : !h.onGround
      ? h.vy < 0
        ? 0
        : 2
      : h.vx
        ? (h.anim >> 3) & 1
        : (h.anim >> 5) & 1;
  stage.image(a.moth[frame]!, (h.x >> 4) - 3, (h.y >> 4) - (16 - HERO_H), {
    flipX: h.facing < 0,
    flipY: h.dead > 0,
    layer: 5,
  });
}

function hud(stage: Stage, s: State, a: Art): void {
  stage.view();
  stage.image(a.seed[0]!, 8, 4, { layer: 21 });
  say(stage, a, `${String(s.taken).padStart(2, '0')}/${LEVEL.seeds.length}`, 20, 4, GOLD);
  say(stage, a, clock(s.time), 104, 4);
  say(stage, a, `FALLS ${s.deaths}`, 196, 4, PALE);
}

function present(s: State, _events: readonly GameEvent[], stage: Stage): void {
  const a = getArt();
  stage.begin(BACKDROP, s.t);
  world(stage, s, a);
  if (s.scene === 'play') return hud(stage, s, a);
  stage.view();
  // An opaque band behind the text: a blend would leave the NES palette.
  stage.rect(0, 40, 256, s.scene === 'title' ? 172 : 168, SHADOW, { layer: 15 });
  if (s.scene === 'title') {
    say(stage, a, 'GLOWMOTH', centre('GLOWMOTH', 3), 56, GOLD, 3);
    say(stage, a, 'HOLLOW', centre('HOLLOW', 3), 88, GOLD, 3);
    say(
      stage,
      a,
      'CARRY THE LIGHT TO THE WAY OUT',
      centre('CARRY THE LIGHT TO THE WAY OUT'),
      132,
      PALE,
    );
    if ((s.t >> 5) & 1 || s.t < 32) say(stage, a, 'PRESS START', centre('PRESS START'), 164);
    if (s.best) say(stage, a, `BEST ${clock(s.best)}`, centre(`BEST ${clock(s.best)}`), 196, GOLD);
    return;
  }
  const lines: [string, number][] = [
    [`TIME   ${clock(s.time)}`, INK],
    [`SEEDS  ${s.taken}/${LEVEL.seeds.length}`, GOLD],
    [`FALLS  ${s.deaths}`, PALE],
    [`BEST   ${clock(s.best)}`, GOLD],
  ];
  say(stage, a, 'THE HOLLOW', centre('THE HOLLOW', 2), 48, GOLD, 2);
  say(stage, a, 'IS LIT!', centre('IS LIT!', 2), 70, GOLD, 2);
  lines.forEach(([t, c], i) => say(stage, a, t, 76, 112 + i * 14, c));
  if (s.t >= 90 && (s.t >> 5) & 1) say(stage, a, 'PRESS START', centre('PRESS START'), 188);
}

export { present, clock };
