// Battles with speed gauges: every fighter's gauge fills with its speed; a full gauge
// means a turn. Gauges wait while a command menu is open or an action plays ("wait"
// mode), so nobody is rushed. Integer maths only.
import { FrameInput } from '@rosie-engine/core';
import { SNES_PAD } from '@rosie-engine/snes';
import {
  ENEMIES,
  EnemyKind,
  ITEMS,
  ITEM_ORDER,
  ItemId,
  MAX_LEVEL,
  PARTY,
  SKILLS,
  SKILLS_OF,
  SkillId,
  expToNext,
} from '../content/data.js';
import { Action, Battle, GameEvent, Hit, State, statsAt } from './state.js';
import { chance, randInt } from './rng.js';

const GAUGE_FULL = 1000;
const ACTION_FRAMES = 44,
  IMPACT_FRAME = 18;
const POPUP_FRAMES = 40;
const INTRO_FRAMES = 40;
const COMMANDS = ['Fight', 'Skill', 'Item', 'Guard', 'Flee'] as const;

const partyRate = (spd: number) => 8 + spd;
const enemyRate = (spd: number) => 6 + spd;

function startBattle(s: State, group: EnemyKind[], boss: boolean) {
  s.music = boss ? 'boss' : 'battle';
  s.battle = {
    boss,
    area: s.map === 'shrine' ? 'shrine' : 'coast',
    enemies: group.map((kind, i) => ({
      kind,
      hp: ENEMIES[kind].hp,
      maxHp: ENEMIES[kind].hp,
      // Staggered starts, a little random.
      gauge: 150 * i + randInt(s, 300),
      hurt: 0,
      dying: 0,
      turns: 0,
    })),
    gauges: s.party.map((m) => (m.hp > 0 ? 200 + randInt(s, 400) + m.spd * 10 : 0)),
    guard: s.party.map(() => false),
    ready: [],
    menu: null,
    queue: [],
    anim: null,
    popups: [],
    phase: 'intro',
    t: 0,
    report: [],
    reportPage: 0,
    exp: 0,
    gold: 0,
    banner: '',
    bannerT: 0,
  };
}

const alive = (b: Battle, i: number) => b.enemies[i]!.hp > 0;
const livingEnemies = (b: Battle) => b.enemies.map((_, i) => i).filter((i) => alive(b, i));
const livingParty = (s: State) => s.party.map((_, i) => i).filter((i) => s.party[i]!.hp > 0);

// Commands of a party member, with the skill menu named for them.
function commandsOf(s: State, member: number): string[] {
  const m = s.party[member]!;
  const list: string[] = [...COMMANDS];
  list[1] = PARTY[m.id].skillMenu;
  if (s.battle?.boss) list.pop();
  return list;
}

function skillList(s: State, member: number): SkillId[] {
  return [...SKILLS_OF[s.party[member]!.id]];
}
function itemList(s: State): ItemId[] {
  return ITEM_ORDER.filter((id) => s.items[id] > 0);
}

// Variance: 7/8 .. 9/8 of the base.
function vary(s: State, base: number): number {
  return Math.max(1, Math.floor((base * (224 + randInt(s, 64))) / 256));
}

function physical(s: State, atk: number, def: number, guard: boolean): number {
  let d = vary(s, Math.max(1, atk * 2 - def));
  if (guard) d = Math.max(1, d >> 1);
  return d;
}

// Works out what an action does (and applies it at the impact frame).
function resolve(s: State, a: Action): { hits: Hit[]; label: string } {
  const b = s.battle!;
  const hits: Hit[] = [];
  const hit = (side: Hit['side'], index: number, amount: number, o: Partial<Hit> = {}) =>
    hits.push({
      side,
      index,
      amount,
      heal: false,
      mp: false,
      miss: false,
      crit: false,
      revive: false,
      ...o,
    });
  const targets = (side: Hit['side'], target: number) =>
    target >= 0 ? [target] : side === 'enemy' ? livingEnemies(b) : livingParty(s);

  if (a.side === 'party') {
    const m = s.party[a.actor]!;
    if (a.kind === 'fight') {
      const e = b.enemies[a.target]!;
      if (chance(s, 1, 32)) hit('enemy', a.target, 0, { miss: true });
      else {
        const crit = chance(s, 1, 16);
        let d = physical(s, m.atk, ENEMIES[e.kind].def, false);
        if (crit) d = (d * 3) >> 1;
        hit('enemy', a.target, d, { crit });
      }
      return { hits, label: '' };
    }
    if (a.kind === 'skill') {
      const sk = SKILLS[a.skill!];
      m.mp -= sk.mp;
      const stat = m[sk.stat];
      const base = sk.power + ((stat * sk.statMul) >> 2);
      for (const t of targets(a.targetSide, a.target)) {
        if (sk.heal) hit('party', t, vary(s, base), { heal: true });
        else {
          const def = ENEMIES[b.enemies[t]!.kind].def;
          const spread = a.target < 0 ? 3 : 4; // area skills hit a little softer
          hit('enemy', t, vary(s, Math.max(1, ((base - (def >> 1)) * spread) >> 2)));
        }
      }
      return { hits, label: sk.name };
    }
    if (a.kind === 'item') {
      const it = ITEMS[a.item!];
      s.items[a.item!]--;
      const t = s.party[a.target]!;
      if (it.revive)
        hit('party', a.target, Math.max(1, (t.maxHp * (it.hp ?? 25)) / 100) | 0, {
          heal: true,
          revive: true,
        });
      else if (it.mp) hit('party', a.target, it.mp, { heal: true, mp: true });
      else hit('party', a.target, it.hp ?? 0, { heal: true });
      return { hits, label: it.name };
    }
    if (a.kind === 'guard') {
      b.guard[a.actor] = true;
      return { hits, label: 'Guard' };
    }
    // Flee: odds depend on speed; never from the boss.
    return { hits, label: '' };
  }
  // Enemy turn.
  const e = b.enemies[a.actor]!;
  const def = ENEMIES[e.kind];
  e.turns++;
  // The boss always uses its special every third turn.
  const special = a.kind === 'special';
  if (special) {
    for (const t of def.special.target === 'all' ? livingParty(s) : [a.target]) {
      const m = s.party[t]!;
      const base = def.special.power + def.mag - (m.def >> 1);
      let d = vary(s, Math.max(2, base));
      if (b.guard[t]) d = Math.max(1, d >> 1);
      hit('party', t, d);
    }
    return { hits, label: def.special.name };
  }
  const m = s.party[a.target]!;
  if (chance(s, 1, 20)) hit('party', a.target, 0, { miss: true });
  else hit('party', a.target, physical(s, def.atk, m.def, b.guard[a.target]!));
  return { hits, label: '' };
}

function applyHits(s: State, hits: Hit[], events: GameEvent[]) {
  const b = s.battle!;
  let anyHurt = false,
    anyCrit = false,
    anyMiss = false,
    anyDown = false;
  for (const h of hits) {
    b.popups.push({
      side: h.side,
      index: h.index,
      value: h.amount,
      heal: h.heal,
      mp: h.mp,
      miss: h.miss,
      t: 0,
    });
    if (h.miss) {
      anyMiss = true;
      continue;
    }
    if (h.side === 'enemy') {
      const e = b.enemies[h.index]!;
      e.hp = Math.max(0, e.hp - h.amount);
      e.hurt = 12;
      anyHurt = true;
      if (h.crit) anyCrit = true;
      if (e.hp === 0) {
        e.dying = 30;
        e.gauge = 0;
        events.push({ type: 'sfx', id: 'enemyDie' });
      }
      continue;
    }
    const m = s.party[h.index]!;
    if (h.heal) {
      if (h.mp) m.mp = Math.min(m.maxMp, m.mp + h.amount);
      else if (m.hp > 0 || h.revive) m.hp = Math.min(m.maxHp, m.hp + h.amount);
      continue;
    }
    m.hp = Math.max(0, m.hp - h.amount);
    anyHurt = true;
    if (m.hp === 0) {
      anyDown = true;
      b.gauges[h.index] = 0;
      b.ready = b.ready.filter((r) => r !== h.index);
      if (b.menu?.member === h.index) b.menu = null;
    }
  }
  if (anyDown) events.push({ type: 'sfx', id: 'partyDown' });
  else if (anyCrit) events.push({ type: 'sfx', id: 'crit' });
  else if (anyHurt) events.push({ type: 'sfx', id: 'hit' });
  else if (anyMiss) events.push({ type: 'sfx', id: 'miss' });
}

// Starts the next queued action whose actor can still act, retargeting if needed.
function nextAction(s: State, events: GameEvent[]): boolean {
  const b = s.battle!;
  while (b.queue.length) {
    const a = b.queue.shift()!;
    if (a.side === 'party' && s.party[a.actor]!.hp <= 0) continue;
    if (a.side === 'enemy' && !alive(b, a.actor)) continue;
    if (
      a.side === 'party' &&
      (a.kind === 'fight' || (a.kind === 'skill' && a.target >= 0 && a.targetSide === 'enemy'))
    ) {
      if (!alive(b, a.target)) {
        const l = livingEnemies(b);
        if (!l.length) continue;
        a.target = l[0]!;
      }
    }
    if (a.side === 'enemy' && a.target >= 0 && s.party[a.target]!.hp <= 0) {
      const l = livingParty(s);
      if (!l.length) continue;
      a.target = l[randInt(s, l.length)]!;
    }
    if (a.side === 'party' && a.kind === 'flee') {
      const fast = s.party.reduce((n, m) => n + (m.hp > 0 ? m.spd : 0), 0);
      const slow = b.enemies.reduce((n, e, i) => n + (alive(b, i) ? ENEMIES[e.kind].spd : 0), 0);
      if (randInt(s, fast + slow) < fast + 6) {
        events.push({ type: 'sfx', id: 'flee' });
        b.phase = 'fled';
        b.t = 0;
        b.banner = 'Escaped!';
        b.bannerT = 50;
        return true;
      }
      events.push({ type: 'sfx', id: 'buzzer' });
      b.banner = "Couldn't escape!";
      b.bannerT = 50;
      continue;
    }
    // A party member's guard lasts until their next action.
    if (a.side === 'party') b.guard[a.actor] = a.kind === 'guard';
    const sk = a.kind === 'skill' ? SKILLS[a.skill!] : null;
    b.anim = { action: a, t: 0, hits: [], label: '' };
    events.push({
      type: 'sfx',
      id: sk
        ? sk.sfx
        : a.side === 'enemy' && a.kind === 'special'
          ? 'fire'
          : a.kind === 'item'
            ? 'heal'
            : 'slash',
    });
    const r = resolve(s, a);
    b.anim.hits = r.hits;
    b.anim.label = r.label;
    if (r.label) {
      b.banner = r.label;
      b.bannerT = ACTION_FRAMES;
    }
    return true;
  }
  return false;
}

function finish(s: State, events: GameEvent[]) {
  const b = s.battle!;
  if (livingParty(s).length === 0) {
    b.phase = 'lose';
    b.t = 0;
    s.music = null;
    return;
  }
  if (livingEnemies(b).length > 0) return;
  b.phase = 'win';
  b.t = 0;
  s.music = b.boss ? null : 'victory';
  if (b.boss) return;
  b.exp = b.enemies.reduce((n, e) => n + ENEMIES[e.kind].exp, 0);
  b.gold = b.enemies.reduce((n, e) => n + ENEMIES[e.kind].gold, 0);
  s.gold += b.gold;
  b.report = [`Victory! ${b.exp} EXP and ${b.gold} gold.`];
  let leveled = false;
  for (const m of s.party) {
    if (m.hp <= 0) continue;
    m.exp += b.exp;
    while (m.level < MAX_LEVEL && m.exp >= expToNext(m.level)) {
      m.exp -= expToNext(m.level);
      const before = statsAt(m.id, m.level);
      m.level++;
      const after = statsAt(m.id, m.level);
      Object.assign(m, after);
      m.hp += after.maxHp - before.maxHp;
      m.mp += after.maxMp - before.maxMp;
      b.report.push(`${PARTY[m.id].name} reached level ${m.level}!`);
      leveled = true;
    }
  }
  if (leveled) events.push({ type: 'sfx', id: 'levelUp' });
}

// Enemy AI: plain attack, or its special now and then (the boss every third turn).
function enemyTurn(s: State, i: number): Action {
  const b = s.battle!;
  const e = b.enemies[i]!;
  const def = ENEMIES[e.kind];
  const l = livingParty(s);
  const target = l[randInt(s, l.length)]!;
  const special = e.kind === 'boss' ? e.turns % 3 === 2 : chance(s, def.special.chance, 16);
  return {
    side: 'enemy',
    actor: i,
    kind: special ? 'special' : 'fight',
    targetSide: 'party',
    target: special && def.special.target === 'all' ? -1 : target,
  };
}

function updateMenu(s: State, input: FrameInput, events: GameEvent[]) {
  const b = s.battle!;
  const menu = b.menu!;
  const m = menu.member;
  const press = (n: Parameters<typeof SNES_PAD.pressed>[1]) => SNES_PAD.pressed(input, n);
  const move = (n: number) => {
    if (n <= 0) return;
    if (press('Up')) menu.cursor = (menu.cursor + n - 1) % n;
    else if (press('Down')) menu.cursor = (menu.cursor + 1) % n;
    else return;
    events.push({ type: 'sfx', id: 'cursor' });
  };
  const choose = (a: Omit<Action, 'side' | 'actor'>) => {
    b.queue.push({ side: 'party', actor: m, ...a });
    b.ready.shift();
    b.gauges[m] = 0;
    b.menu = null;
    events.push({ type: 'sfx', id: 'confirm' });
  };
  const buzz = () => events.push({ type: 'sfx', id: 'buzzer' });
  const toTarget = (side: 'party' | 'enemy', all: boolean) => {
    menu.level = 'target';
    menu.targetSide = side;
    menu.targetAll = all;
    const l = side === 'enemy' ? livingEnemies(b) : s.party.map((_, i) => i);
    menu.cursor = side === 'enemy' ? (l[0] ?? 0) : m;
    events.push({ type: 'sfx', id: 'confirm' });
  };

  if (menu.level === 'command') {
    const cmds = commandsOf(s, m);
    move(cmds.length);
    if (!press('A')) return;
    menu.command = menu.cursor;
    const c = COMMANDS[menu.cursor]!;
    if (c === 'Fight') return toTarget('enemy', false);
    if (c === 'Guard') return choose({ kind: 'guard', targetSide: 'party', target: m });
    if (c === 'Flee') return choose({ kind: 'flee', targetSide: 'enemy', target: -1 });
    if (c === 'Skill') {
      menu.level = 'skill';
      menu.cursor = 0;
      return void events.push({ type: 'sfx', id: 'confirm' });
    }
    if (!itemList(s).length) return buzz();
    menu.level = 'item';
    menu.cursor = 0;
    return void events.push({ type: 'sfx', id: 'confirm' });
  }
  if (menu.level === 'skill' || menu.level === 'item') {
    const list = menu.level === 'skill' ? skillList(s, m) : itemList(s);
    move(list.length);
    if (press('B')) {
      menu.level = 'command';
      menu.cursor = menu.command;
      return void events.push({ type: 'sfx', id: 'cancel' });
    }
    if (!press('A')) return;
    const pick = list[menu.cursor]!;
    menu.pick = pick;
    if (menu.level === 'skill') {
      const sk = SKILLS[pick as SkillId];
      if (s.party[m]!.mp < sk.mp) return buzz();
      return toTarget(sk.target === 'ally' ? 'party' : 'enemy', sk.target === 'enemies');
    }
    return toTarget('party', false);
  }
  // Target selection.
  if (press('B')) {
    const back =
      COMMANDS[menu.command] === 'Fight' ? 'command' : menu.command === 1 ? 'skill' : 'item';
    menu.level = back;
    menu.cursor = back === 'command' ? menu.command : 0;
    return void events.push({ type: 'sfx', id: 'cancel' });
  }
  if (!menu.targetAll) {
    const l = menu.targetSide === 'enemy' ? livingEnemies(b) : s.party.map((_, i) => i);
    const k = Math.max(0, l.indexOf(menu.cursor));
    if (press('Up') || press('Left')) menu.cursor = l[(k + l.length - 1) % l.length]!;
    else if (press('Down') || press('Right')) menu.cursor = l[(k + 1) % l.length]!;
    if (SNES_PAD.anyPressed(input, ['Up', 'Down', 'Left', 'Right']))
      events.push({ type: 'sfx', id: 'cursor' });
  }
  if (!press('A')) return;
  const c = COMMANDS[menu.command]!;
  const target = menu.targetAll ? -1 : menu.cursor;
  if (c === 'Fight') return choose({ kind: 'fight', targetSide: 'enemy', target });
  if (c === 'Skill')
    return choose({
      kind: 'skill',
      skill: menu.pick as SkillId,
      targetSide: menu.targetSide,
      target,
    });
  // Items: a salve only works on the fallen, the rest only on the living.
  const it = ITEMS[menu.pick as ItemId];
  const down = s.party[target]!.hp <= 0;
  if (!!it.revive !== down) return buzz();
  choose({ kind: 'item', item: menu.pick as ItemId, targetSide: 'party', target });
}

// One battle frame. Returns 'won' | 'lost' | 'fled' when the battle is over.
function updateBattle(
  s: State,
  input: FrameInput,
  events: GameEvent[],
): 'won' | 'lost' | 'fled' | null {
  const b = s.battle!;
  b.t++;
  if (b.bannerT) b.bannerT--;
  for (const e of b.enemies) {
    if (e.hurt) e.hurt--;
    if (e.dying) e.dying--;
  }
  b.popups = b.popups.filter((p) => ++p.t < POPUP_FRAMES);

  if (b.phase === 'intro') {
    if (b.t >= INTRO_FRAMES) {
      b.phase = 'run';
      b.t = 0;
    }
    return null;
  }
  if (b.phase === 'fled') return b.t > 40 ? 'fled' : null;
  if (b.phase === 'lose') return b.t > 70 ? 'lost' : null;
  if (b.phase === 'win') {
    if (b.boss) return b.t > 60 ? 'won' : null;
    if (b.t < 30 || !SNES_PAD.anyPressed(input, ['A', 'B'])) return null;
    events.push({ type: 'sfx', id: 'cursor' });
    if (++b.reportPage < b.report.length) return null;
    return 'won';
  }

  if (b.anim) {
    const a = b.anim;
    a.t++;
    if (a.t === IMPACT_FRAME) applyHits(s, a.hits, events);
    if (a.t >= ACTION_FRAMES) {
      b.anim = null;
      finish(s, events);
    }
    return null;
  }
  if (nextAction(s, events)) return null;
  if (b.menu) {
    updateMenu(s, input, events);
    return null;
  }
  if (b.ready.length) {
    const m = b.ready[0]!;
    if (s.party[m]!.hp <= 0) {
      b.ready.shift();
      return null;
    }
    b.menu = {
      member: m,
      level: 'command',
      cursor: 0,
      command: 0,
      pick: '',
      targetSide: 'enemy',
      targetAll: false,
    };
    events.push({ type: 'sfx', id: 'cursor' });
    return null;
  }
  // Gauges fill.
  s.party.forEach((m, i) => {
    if (
      m.hp <= 0 ||
      b.ready.includes(i) ||
      b.queue.some((q) => q.side === 'party' && q.actor === i)
    )
      return;
    b.gauges[i] = Math.min(GAUGE_FULL, b.gauges[i]! + partyRate(m.spd));
    if (b.gauges[i] === GAUGE_FULL) b.ready.push(i);
  });
  b.enemies.forEach((e, i) => {
    if (e.hp <= 0) return;
    e.gauge += enemyRate(ENEMIES[e.kind].spd);
    if (e.gauge >= GAUGE_FULL) {
      e.gauge = 0;
      b.queue.push(enemyTurn(s, i));
    }
  });
  return null;
}

export {
  GAUGE_FULL,
  ACTION_FRAMES,
  IMPACT_FRAME,
  POPUP_FRAMES,
  INTRO_FRAMES,
  startBattle,
  updateBattle,
  commandsOf,
  skillList,
  itemList,
  livingEnemies,
  livingParty,
};
