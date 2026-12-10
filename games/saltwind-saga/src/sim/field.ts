// Walking the maps: grid movement, talking, chests, exits, random encounters, the menu.
import { FrameInput } from '@rosie-engine/core';
import { SNES_PAD } from '@rosie-engine/snes';
import { ENCOUNTERS, ENCOUNTER_STEPS, ITEMS, START, TEXT } from '../content/data.js';
import { MAPS } from '../content/maps.js';
import { say } from './dialog.js';
import { randInt } from './rng.js';
import { GameEvent, State } from './state.js';
import { DIRS, blocked, chestAt, mapOf, npcAt, tileName } from './world.js';
import { startFade } from './scene.js';

const WALK_SPEED = 2,
  DASH_SPEED = 4;
const DIR_BUTTONS = ['Down', 'Up', 'Left', 'Right'] as const;

function resetEncounter(s: State) {
  s.steps = ENCOUNTER_STEPS.min + randInt(s, ENCOUNTER_STEPS.spread);
}

function talk(s: State, events: GameEvent[]) {
  const p = s.player;
  const [dx, dy] = DIRS[p.facing]!;
  let tx = p.x + dx,
    ty = p.y + dy;
  const map = mapOf(s);
  // Across a counter: talk to whoever stands behind it.
  if (tileName(map, tx, ty) === 'counter') {
    tx += dx;
    ty += dy;
  }
  const n = npcAt(s, tx, ty);
  if (n >= 0) {
    const npc = map.npcs[n]!;
    events.push({ type: 'sfx', id: 'confirm' });
    if (npc.talk === 'inn')
      return say(s, TEXT.innAsk, 'none', { id: 'inn', options: ['Yes', 'No'], cursor: 0 });
    if (npc.talk === 'elder') {
      s.flags.metElder = true;
      return say(s, s.flags.bossBeaten ? TEXT.elderAfter : TEXT.elder);
    }
    return say(s, TEXT[npc.talk as 'fisher' | 'child']);
  }
  const chest = chestAt(s, tx, ty);
  if (chest) {
    if (s.chests & (1 << chest.id)) return say(s, TEXT.chestEmpty);
    s.chests |= 1 << chest.id;
    events.push({ type: 'sfx', id: 'chest' });
    if (chest.item === 'gold') {
      s.gold += chest.count;
      return say(s, [`Found ${chest.count} gold!`]);
    }
    s.items[chest.item] += chest.count;
    return say(s, [`Found ${chest.count} x ${ITEMS[chest.item].name}!`]);
  }
  const sign = map.signs.find((g) => g.x === tx && g.y === ty);
  if (sign) {
    events.push({
      type: 'sfx',
      id: sign.talk === 'door' || sign.talk === 'locked' ? 'door' : 'confirm',
    });
    say(s, TEXT[sign.talk as 'signVillage' | 'signCave' | 'door' | 'locked']);
  }
}

// The inn's Yes/No.
function answerInn(s: State, yes: boolean, events: GameEvent[]) {
  if (!yes) return say(s, TEXT.innNo);
  if (s.gold < START.innCost) {
    events.push({ type: 'sfx', id: 'buzzer' });
    return say(s, TEXT.innPoor);
  }
  s.gold -= START.innCost;
  for (const m of s.party) {
    m.hp = m.maxHp;
    m.mp = m.maxMp;
  }
  events.push({ type: 'sfx', id: 'inn' });
  say(s, TEXT.innYes);
}

// Arrived on a new tile: exits, the boss, encounters.
function arrive(s: State, events: GameEvent[]) {
  const p = s.player;
  const map = mapOf(s);
  const exit = map.exits.find((e) => e.x === p.x && e.y === p.y);
  if (exit) {
    events.push({ type: 'sfx', id: 'door' });
    return startFade(s, {
      scene: 'field',
      map: exit.to,
      x: exit.tx,
      y: exit.ty,
      facing: exit.facing,
    });
  }
  if (
    map.bossTrigger &&
    !s.flags.bossBeaten &&
    p.x === map.bossTrigger.x &&
    p.y === map.bossTrigger.y
  ) {
    s.music = null;
    events.push({ type: 'sfx', id: 'bell' });
    return say(s, TEXT.bossIntro, 'boss');
  }
  if (map.encounters && map.encounterTiles.split(',').includes(tileName(map, p.x, p.y))) {
    if (--s.steps <= 0) {
      resetEncounter(s);
      const groups = ENCOUNTERS[map.encounters];
      const group = groups[randInt(s, groups.length)]!;
      events.push({ type: 'sfx', id: 'encounter' });
      startFade(s, { scene: 'battle', group: [...group], boss: false }, true);
    }
  }
}

function moveWanderers(s: State) {
  for (const w of s.wanderers) {
    if (w.moving) {
      w.moveT += 1;
      if (w.moveT >= 16) {
        w.x += DIRS[w.facing]![0];
        w.y += DIRS[w.facing]![1];
        w.moving = false;
        w.moveT = 0;
        w.wait = 40 + randInt(s, 80);
      }
      continue;
    }
    if (--w.wait > 0) continue;
    const dir = randInt(s, 4);
    w.facing = dir;
    const home = MAPS[s.map].npcs.find((n) => n.wander)!;
    const nx = w.x + DIRS[dir]![0],
      ny = w.y + DIRS[dir]![1];
    const p = s.player;
    const playerThere =
      (p.x === nx && p.y === ny) ||
      (p.moving && p.x + DIRS[p.facing]![0] === nx && p.y + DIRS[p.facing]![1] === ny);
    if (
      Math.abs(nx - home.x) <= 2 &&
      Math.abs(ny - home.y) <= 1 &&
      !playerThere &&
      !blocked(s, nx, ny) &&
      !(nx === w.x && ny === w.y)
    )
      w.moving = true;
    else w.wait = 30;
  }
}

function updateField(s: State, input: FrameInput, events: GameEvent[]) {
  const p = s.player;
  if (s.menu.open) {
    s.menu.t++;
    if (SNES_PAD.anyPressed(input, ['B', 'X', 'Start', 'A'])) {
      s.menu.open = false;
      events.push({ type: 'sfx', id: 'cancel' });
    }
    return;
  }
  moveWanderers(s);
  if (p.moving) {
    const speed = SNES_PAD.held(input, 'B') ? DASH_SPEED : WALK_SPEED;
    p.moveT += speed;
    p.walk += speed;
    if (p.moveT >= 16) {
      p.x += DIRS[p.facing]![0];
      p.y += DIRS[p.facing]![1];
      p.moving = false;
      p.moveT = 0;
      arrive(s, events);
      if (s.fade || s.dialog) return;
    } else return;
  }
  if (SNES_PAD.anyPressed(input, ['X', 'Start'])) {
    s.menu = { open: true, t: 0 };
    events.push({ type: 'sfx', id: 'confirm' });
    return;
  }
  if (SNES_PAD.pressed(input, 'A')) return talk(s, events);
  for (let d = 0; d < 4; d++) {
    if (!SNES_PAD.held(input, DIR_BUTTONS[d]!)) continue;
    p.facing = d;
    const nx = p.x + DIRS[d]![0],
      ny = p.y + DIRS[d]![1];
    if (!blocked(s, nx, ny)) p.moving = true;
    break;
  }
  if (!p.moving) p.walk = 0;
}

export { updateField, answerInn, resetEncounter };
