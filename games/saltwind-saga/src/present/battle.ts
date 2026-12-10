// The battle screen: backdrop on BG1 (rippling through HDMA scroll in the shrine),
// monsters on the left and the party on the right as sprites, effects, rising numbers,
// and the menus on BG3.
import { fixedSin } from '@rosie-engine/core';
import { HdmaWrite, VirtualSnesPpu } from '@rosie-engine/snes';
import { ENEMIES, ITEMS, PARTY, SKILLS, SkillId, ItemId } from '../content/data.js';
import { Battle, State } from '../sim/state.js';
import {
  ACTION_FRAMES,
  GAUGE_FULL,
  IMPACT_FRAME,
  commandsOf,
  itemList,
  skillList,
} from '../sim/battle.js';
import { Frame } from './frame.js';
import { DIGITS, IMAGES, SpriteName } from './assets.js';
import { loadBattle, uiOffset } from './console.js';

// Battle sprite palettes.
const PAL = { kael: 0, lyra: 1, bram: 2, fx: 3, enemyA: 4, enemyB: 5, boss: 6, digits: 7 };
const ENEMY_IMAGE = { jelly: 'jelly', crab: 'crab', wraith: 'wraith', boss: 'boss' } as const;
const ENEMY_PAL = { jelly: PAL.enemyA, crab: PAL.enemyA, wraith: PAL.enemyB, boss: PAL.boss };

// Top-left corners of the monsters, by group size.
const ENEMY_AT: Record<number, readonly (readonly [number, number])[]> = {
  1: [[48, 80]],
  2: [
    [24, 70],
    [76, 98],
  ],
  3: [
    [16, 64],
    [76, 82],
    [16, 104],
  ],
};
const enemyPos = (b: Battle, i: number): [number, number] =>
  b.boss ? [28, 56] : ([...(ENEMY_AT[b.enemies.length] ?? ENEMY_AT[3]!)[i]!] as [number, number]);
const memberPos = (i: number): [number, number] => [186 + i * 14, 80 + i * 19];

function enemyCenter(b: Battle, i: number): [number, number] {
  const [x, y] = enemyPos(b, i);
  const size = ENEMIES[b.enemies[i]!.kind].size;
  return [x + size / 2, y + size / 2];
}

function drawNumber(f: Frame, value: number | 'Miss', cx: number, y: number) {
  const text = value === 'Miss' ? 'Mis' : String(value);
  const w = text.length * 7 + (value === 'Miss' ? 7 : 0);
  let x = cx - (w >> 1);
  for (const ch of text) {
    f.image(DIGITS[ch]!, x, y, PAL.digits, { priority: 3 });
    x += 7;
  }
  if (value === 'Miss') f.image(DIGITS.s!, x, y, PAL.digits, { priority: 3 });
}

function drawBattle(s: State, ppu: VirtualSnesPpu, f: Frame): HdmaWrite[] {
  const b = s.battle!;
  loadBattle(ppu, b.area);
  const ox = uiOffset(ppu),
    // Extra text cells either side on a wide picture: the bottom windows reach the edges.
    edge = (ox + 7) >> 3;
  const hdma: HdmaWrite[] = [];
  const t = s.frame;
  // The shrine's backdrop ripples: a different scroll per line (only above the menus).
  if (b.area === 'shrine') {
    for (let line = 0; line < 144; line += 2) {
      const dx = (fixedSin(line * 48 + t * 24) * 3) >> 16;
      hdma.push({ line, target: 'scroll', bg: 0, x: (dx - ox) & 511, y: 0 });
    }
    hdma.push({ line: 144, target: 'scroll', bg: 0, x: -ox & 511, y: 0 });
  }

  const anim = b.anim;
  const acting = (side: 'party' | 'enemy', i: number) =>
    !!anim && anim.action.side === side && anim.action.actor === i && anim.t < ACTION_FRAMES - 8;

  // Popups (numbers) first: they must be in front of everything.
  for (const p of b.popups) {
    const rise = p.t < 10 ? p.t : 10 + ((p.t - 10) >> 3);
    let cx: number, cy: number;
    if (p.side === 'enemy') [cx, cy] = enemyCenter(b, p.index);
    else {
      const [x, y] = memberPos(p.index);
      cx = x + 8;
      cy = y + 8;
    }
    drawNumber(f, p.miss ? 'Miss' : p.value, cx, cy - 4 - rise);
  }
  // Cursor (in front of the monsters and party).
  const menu = b.menu;
  if (menu && menu.level === 'target' && (t >> 3) & 1) {
    const targets = menu.targetAll
      ? menu.targetSide === 'enemy'
        ? b.enemies.map((_, i) => i).filter((i) => b.enemies[i]!.hp > 0)
        : s.party.map((_, i) => i)
      : [menu.cursor];
    for (const i of targets) {
      if (menu.targetSide === 'enemy') {
        const [x, y] = enemyPos(b, i);
        f.image(IMAGES.cursor, x - 14, y + 8, PAL.fx, { priority: 3 });
      } else {
        const [x, y] = memberPos(i);
        f.image(IMAGES.cursor, x - 16, y + 4, PAL.fx, { priority: 3 });
      }
    }
  }
  // Effects on the targets around the impact frame.
  if (anim && anim.t >= IMPACT_FRAME - 10 && anim.t < IMPACT_FRAME + 10) {
    const a = anim.action;
    const fx =
      a.kind === 'skill'
        ? SKILLS[a.skill!].fx
        : a.kind === 'item'
          ? 'heal'
          : a.kind === 'special'
            ? 'fire'
            : a.kind === 'fight'
              ? 'slash'
              : null;
    if (fx) {
      const frame = ((anim.t >> 2) & 1) as 0 | 1;
      const img = IMAGES[`${fx}${frame}` as SpriteName];
      for (const h of anim.hits) {
        let cx: number, cy: number;
        if (h.side === 'enemy') [cx, cy] = enemyCenter(b, h.index);
        else {
          const [x, y] = memberPos(h.index);
          cx = x + 8;
          cy = y + 12;
        }
        f.image(img, cx - 8, cy - 8, PAL.fx, { priority: 3 });
      }
    }
  }

  // Party.
  s.party.forEach((m, i) => {
    const y = memberPos(i)[1];
    let x = memberPos(i)[0];
    const ready = menu?.member === i;
    const hurt = b.popups.some(
      (p) => p.side === 'party' && p.index === i && !p.heal && !p.miss && p.t < 14,
    );
    if (ready || acting('party', i)) x -= 14;
    let pose: 'Idle' | 'Act' | 'Hurt' | 'Down' = 'Idle';
    if (m.hp <= 0) pose = 'Down';
    else if (acting('party', i) && anim!.t > 4) pose = 'Act';
    else if (hurt) {
      pose = 'Hurt';
      x += (t >> 1) & 1 ? 2 : 0;
    } else if (b.phase === 'win' && (t >> 4) & 1) pose = 'Act';
    const img = IMAGES[`${m.id}${pose}` as SpriteName];
    f.image(img, x, y, PAL[m.id]);
    f.image(IMAGES.shadow, x, y + 16, PAL.fx, { priority: 1 });
  });

  // Monsters.
  b.enemies.forEach((e, i) => {
    const visible = e.hp > 0 ? !(e.hurt && (t >> 1) & 1) : e.dying > 0 && (e.dying >> 1) & 1;
    if (!visible) return;
    let [x, y] = enemyPos(b, i);
    if (acting('enemy', i) && anim!.t < 14) x += anim!.t < 7 ? anim!.t : 14 - anim!.t;
    // Slides in from past the left edge of the picture.
    if (b.phase === 'intro') x -= Math.floor((Math.max(0, 40 - b.t) * (160 + ox)) / 40);
    if (e.kind === 'boss') y += (fixedSin(t * 20) * 3) >> 16;
    f.image(IMAGES[ENEMY_IMAGE[e.kind]], x, y, ENEMY_PAL[e.kind]);
  });

  // Windows: monsters on the left, party on the right; menus over the monster list.
  f.window(-edge, 18, 13 + edge, 10);
  const names = new Map<string, number>();
  for (const e of b.enemies)
    if (e.hp > 0) names.set(ENEMIES[e.kind].name, (names.get(ENEMIES[e.kind].name) ?? 0) + 1);
  [...names].forEach(([name, n], row) =>
    f.print(1, 19 + row * 2, n > 1 ? `${name.split(' ')[1] ?? name} x${n}` : name, 0),
  );
  f.window(13, 18, 19 + edge, 10);
  s.party.forEach((m, i) => {
    const y = 19 + i * 3;
    const lit = menu?.member === i;
    f.print(14, y, PARTY[m.id].name, lit ? 2 : m.hp ? 0 : 1);
    f.print(
      18,
      y,
      `${String(m.hp).padStart(3)}/${String(m.maxHp).padStart(3)}`,
      m.hp ? (m.hp * 4 < m.maxHp ? 2 : 0) : 1,
    );
    f.print(26, y, `${String(m.mp).padStart(3)}`, 3);
    // Speed gauge: 8 cells.
    const fill = m.hp ? Math.floor((b.gauges[i]! * 8) / GAUGE_FULL) : 0;
    let bar = '';
    for (let k = 0; k < 8; k++) bar += k < fill ? '*' : '.';
    f.print(18, y + 1, bar, fill === 8 ? 2 : 3);
  });

  if (menu) {
    const m = menu.member;
    if (menu.level === 'command' || menu.level === 'target') {
      const cmds = commandsOf(s, m);
      f.window(-edge, 18, 13 + edge, 10);
      cmds.forEach((c, i) =>
        f.print(2, 19 + i, c, menu.level === 'command' || i === menu.command ? 0 : 1),
      );
      if (menu.level === 'command') f.print(1, 19 + menu.cursor, '>', 2);
      else f.print(1, 19 + menu.command, '>', 1);
    } else {
      const list: string[] =
        menu.level === 'skill'
          ? skillList(s, m).map(
              (id: SkillId) => `${SKILLS[id].name.padEnd(9)}${String(SKILLS[id].mp).padStart(2)}`,
            )
          : itemList(s).map((id: ItemId) => `${ITEMS[id].name.padEnd(10)}${s.items[id]}`);
      f.window(-edge, 18, 15 + edge, 10);
      list.forEach((line, i) => {
        const id = menu.level === 'skill' ? skillList(s, m)[i]! : null;
        const short = id ? s.party[m]!.mp < SKILLS[id].mp : false;
        f.print(2, 19 + i, line, short ? 1 : 0);
      });
      f.print(1, 19 + menu.cursor, '>', 2);
    }
  }

  // Banner: skill names, escape messages; the victory report.
  if (b.phase === 'win' && !b.boss && b.t >= 30 && b.reportPage < b.report.length) {
    f.window(1, 1, 30, 4);
    f.print(2, 2, b.report[b.reportPage]!, 0);
  } else if (b.bannerT > 0 && b.banner) {
    const w = b.banner.length + 4;
    f.window(16 - (w >> 1), 1, w, 3);
    f.print(18 - (w >> 1), 2, b.banner, 2);
  } else if (b.phase === 'intro' && b.t < 36) {
    const text = b.boss ? 'The Bellwyrm rises!' : `${ENEMIES[b.enemies[0]!.kind].name} appears!`;
    const w = text.length + 4;
    f.window(16 - (w >> 1), 1, w, 3);
    f.print(18 - (w >> 1), 2, text, 0);
  }
  return hdma;
}

export { drawBattle, PAL as BATTLE_PAL };
