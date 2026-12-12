// The field: BG1 metatiles, BG2 their color-0 fill, sprites for people, the menu window.
// In the shrine, color math subtracts a fixed color that HDMA darkens toward the top.
import { HdmaWrite, LAYER, VirtualSnesPpu, rgb15 } from '@rosie-engine/snes';
import { ITEMS, ITEM_ORDER, PARTY } from '../content/data.js';
import { LEGEND, MAPS } from '../content/maps.js';
import { State } from '../sim/state.js';
import { DIRS } from '../sim/world.js';
import { Frame } from './frame.js';
import { IMAGES, META, SpriteName, VRAM } from './assets.js';
import { loadField } from './console.js';

const HERO_FRAMES: readonly [SpriteName, SpriteName][] = [
  ['heroDown0', 'heroDown1'],
  ['heroUp0', 'heroUp1'],
  ['heroSide0', 'heroSide1'],
  ['heroSide0', 'heroSide1'],
];
// Field sprite palettes.
const PAL = { hero: 0, villager: 1, elder: 2, fx: 3 };

// The view of a `width`-pixel picture: centered on the player, inside the map, or centered
// on the map when the map is narrower than the picture.
function camera(s: State, width = 256) {
  const p = s.player;
  const map = MAPS[s.map];
  const [dx, dy] = DIRS[p.facing]!;
  const px = p.x * 16 + (p.moving ? dx * p.moveT : 0),
    py = p.y * 16 + (p.moving ? dy * p.moveT : 0);
  const w = map.rows[0]!.length * 16,
    h = map.rows.length * 16;
  return {
    px,
    py,
    cx: w < width ? (w - width) >> 1 : Math.max(0, Math.min(w - width, px + 8 - (width >> 1))),
    cy: Math.max(0, Math.min(h - 224, py + 8 - 112)),
  };
}

// Writes the metatiles in view into the BG1 and BG2 maps and scrolls both layers there.
function drawMap(s: State, ppu: VirtualSnesPpu, cx: number, cy: number) {
  const map = MAPS[s.map];
  // Metatiles in view into the 64x32 maps (positions wrap, like the scroll).
  const mx0 = cx >> 4,
    my0 = cy >> 4;
  const water = (s.frame >> 5) & 1 ? 'waterB' : 'waterA';
  for (let my = my0; my <= my0 + 14; my++)
    for (let mx = mx0; mx <= mx0 + ((ppu.width + 15) >> 4); mx++) {
      const row = map.rows[my];
      // Past the left or right edge (a map narrower than the picture), the edge column
      // repeats: trees, sea and sand run on, cave walls stay walls.
      const col = row ? Math.max(0, Math.min(row.length - 1, mx)) : 0;
      let name = row ? (LEGEND[row[col]!] ?? 'grass') : 'tree';
      if (name === 'waterA') name = water;
      if (name === 'chestClosed') {
        const chest = map.chests.find((c) => c.x === col && c.y === my);
        if (chest && s.chests & (1 << chest.id)) name = 'chestOpen';
      }
      const m = META[name] ?? META.grass!;
      const ex = (mx * 2) & 63,
        ey = (my * 2) & 31;
      for (let k = 0; k < 4; k++) {
        const col = (ex + (k & 1)) & 63,
          rowE = (ey + (k >> 1)) & 31;
        const off = (col >> 5) * 0x400 + rowE * 32 + (col & 31);
        ppu.vram[VRAM.bg1Map + off] = m.tiles[k]!;
        ppu.vram[VRAM.bg2Map + off] = m.fill;
      }
    }
  ppu.revisions.vram++;
  for (const l of [0, 1]) {
    ppu.bg[l]!.scrollX = cx & 511;
    ppu.bg[l]!.scrollY = cy & 255;
  }
}

// Draws the player and the villagers as sprites, the lowest on screen in front.
function drawPeople(s: State, f: Frame, px: number, py: number, cx: number, cy: number) {
  const map = MAPS[s.map];
  // People, sorted so the lower one is in front (lower OAM index wins).
  const people: { y: number; draw: () => void }[] = [];
  const p = s.player;
  const step = p.moving ? (p.walk >> 3) & 1 : 0;
  people.push({
    y: py,
    draw: () =>
      f.image(IMAGES[HERO_FRAMES[p.facing]![step]!], px - cx, py - cy - 4, PAL.hero, {
        hflip: p.facing === 2,
      }),
  });
  let w = 0;
  for (const n of map.npcs) {
    let x = n.x * 16,
      y = n.y * 16;
    if (n.wander) {
      const q = s.wanderers[w++]!;
      const [dx, dy] = DIRS[q.facing]!;
      x = q.x * 16 + (q.moving ? dx * q.moveT : 0);
      y = q.y * 16 + (q.moving ? dy * q.moveT : 0);
    }
    const bob =
      (s.frame >> 5) & 1 || (n.wander && s.wanderers[w - 1]!.moving && (s.frame >> 3) & 1) ? 1 : 0;
    const name: SpriteName =
      n.sprite === 'elder'
        ? bob
          ? 'elderDown1'
          : 'elderDown0'
        : bob
          ? 'villagerDown1'
          : 'villagerDown0';
    people.push({
      y,
      draw: () =>
        f.image(IMAGES[name], x - cx, y - cy - 4, n.sprite === 'elder' ? PAL.elder : PAL.villager),
    });
  }
  people.sort((a, b) => b.y - a.y);
  // Sprites go in OAM in order; the first drawn is in front, so draw the front one first.
  for (const person of people) {
    if (person.y - cy < -32 || person.y - cy > 240) continue;
    person.draw();
  }
}

// Draws the field menu when it is open: party, gold and items.
function drawFieldMenu(s: State, f: Frame) {
  if (!s.menu.open) return;
  f.window(1, 1, 30, 14);
  s.party.forEach((m, i) => {
    const y = 2 + i * 4;
    f.print(3, y, PARTY[m.id].name, 2);
    f.print(10, y, `Lv ${m.level}`);
    f.print(3, y + 1, `HP ${String(m.hp).padStart(3)}/${m.maxHp}`, m.hp ? 0 : 1);
    f.print(17, y + 1, `MP ${String(m.mp).padStart(3)}/${m.maxMp}`, 3);
    f.print(17, y, `EXP ${m.exp}`, 1);
  });
  f.window(1, 16, 30, 7);
  f.print(3, 17, `Gold ${s.gold}`, 2);
  f.print(16, 17, MAPS[s.map].name, 3);
  ITEM_ORDER.forEach((id, i) =>
    f.print(
      3 + (i % 2) * 13,
      19 + (i >> 1),
      `${ITEMS[id].name} x${s.items[id]}`,
      s.items[id] ? 0 : 1,
    ),
  );
}

// In the shrine, sets up color math and returns the HDMA writes that darken the top.
function shrineAmbience(s: State, ppu: VirtualSnesPpu): HdmaWrite[] {
  // Shrine ambience: subtract a dark blue-grey, strongest at the top of the screen.
  const hdma: HdmaWrite[] = [];
  if (s.map === 'shrine') {
    ppu.colorMath.layers = LAYER.BG1 | LAYER.BG2 | LAYER.BACKDROP;
    ppu.colorMath.subtract = true;
    for (let line = 0; line < 224; line += 8) {
      const k = Math.max(0, 14 - (line >> 4));
      hdma.push({ line, target: 'fixedColor', color: rgb15(k * 8, k * 7, k * 4) });
    }
  }
  return hdma;
}

function drawField(s: State, ppu: VirtualSnesPpu, f: Frame): HdmaWrite[] {
  loadField(ppu);
  const { px, py, cx, cy } = camera(s, ppu.width);
  drawMap(s, ppu, cx, cy);
  drawPeople(s, f, px, py, cx, cy);
  drawFieldMenu(s, f);
  return shrineAmbience(s, ppu);
}

export { drawField, camera };
