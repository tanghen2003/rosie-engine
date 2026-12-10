// A bot that plays Saltwind Saga from the title to the ending: it reads the state, walks
// with breadth-first search, grinds a few levels in the tall grass, rests at the inn,
// and fights with simple rules (heal when low, otherwise attack the first monster).
import { SNES_BUTTON } from '@rosie-engine/snes';
import { blocked, tileName, mapOf } from '../dist/sim/world.js';

const B = SNES_BUTTON;
const DIRS = [
  [0, 1, B.Down],
  [0, -1, B.Up],
  [-1, 0, B.Left],
  [1, 0, B.Right],
];

// First step (a button) toward the goal tile, or null if unreachable/arrived.
function pathStep(s, gx, gy, through = false) {
  const p = s.player;
  if (p.x === gx && p.y === gy) return null;
  const key = (x, y) => y * 1000 + x;
  const prev = new Map([[key(p.x, p.y), -1]]);
  const queue = [[p.x, p.y]];
  while (queue.length) {
    const [x, y] = queue.shift();
    for (let d = 0; d < 4; d++) {
      const nx = x + DIRS[d][0],
        ny = y + DIRS[d][1];
      const k = key(nx, ny);
      if (prev.has(k)) continue;
      const goal = nx === gx && ny === gy;
      if (!(goal && through) && blocked(s, nx, ny)) continue;
      prev.set(k, d);
      if (goal) {
        // Walk back to the first step.
        let cx = nx,
          cy = ny,
          first = d;
        while (true) {
          const dd = prev.get(key(cx, cy));
          if (dd === -1) break;
          first = dd;
          cx -= DIRS[dd][0];
          cy -= DIRS[dd][1];
        }
        return first;
      }
      queue.push([nx, ny]);
    }
  }
  return null;
}

function createBot() {
  let tapPhase = false;
  let wanderDir = 0;
  // Press a button on alternate frames (so every press is a fresh edge).
  const tap = (button) => {
    tapPhase = !tapPhase;
    return tapPhase
      ? { held: button, edges: [{ button, down: true }] }
      : { held: 0, edges: [{ button, down: false }] };
  };
  const hold = (button) => ({ held: button });

  function battle(s) {
    const b = s.battle;
    const m = b.menu;
    if (!m) return tap(B.A); // advance victory pages; harmless otherwise
    const me = s.party[m.member];
    const hurt = s.party.findIndex((x) => x.hp > 0 && x.hp * 5 < x.maxHp * 2);
    const fallen = s.party.findIndex((x) => x.hp <= 0);
    if (m.level === 'command') {
      let want = 0; // Fight
      if (me.id === 'lyra' && hurt >= 0 && me.mp >= 5) want = 1;
      else if (fallen >= 0 && s.items.salve > 0) want = 2;
      else if (hurt >= 0 && s.items.tonic > 0 && me.id !== 'lyra') want = 2;
      else if (me.id === 'lyra' && me.mp >= 6) want = 1;
      if (m.cursor !== want) return tap(B.Down);
      return tap(B.A);
    }
    if (m.level === 'skill') {
      // Lyra: Mend (2) when someone is hurt, otherwise Flare (0).
      const want = hurt >= 0 ? 2 : 0;
      if (m.cursor !== want) return tap(B.Down);
      return tap(B.A);
    }
    if (m.level === 'item') {
      const items = ['tonic', 'ether', 'salve'].filter((id) => s.items[id] > 0);
      const want = items.indexOf(fallen >= 0 && s.items.salve > 0 ? 'salve' : 'tonic');
      if (want < 0) return tap(B.B);
      if (m.cursor !== want) return tap(B.Down);
      return tap(B.A);
    }
    // Target: allies for heals, the first living monster otherwise.
    if (m.targetSide === 'party') {
      const want = m.pick === 'salve' ? fallen : hurt >= 0 ? hurt : m.member;
      if (want >= 0 && m.cursor !== want) return tap(B.Down);
      return tap(B.A);
    }
    return tap(B.A);
  }

  function goal(s) {
    const avgLevel = s.party.reduce((n, m) => n + m.level, 0) / 3;
    const weak = s.party.some((m) => m.hp * 2 < m.maxHp);
    if (!s.flags.metElder) return { map: 'village', x: 14, y: 10, face: 1 }; // talk to the elder
    if (s.map === 'village') {
      if (weak && s.gold >= 10) return { map: 'village', x: 3, y: 13, face: 1, inn: true };
      return { map: 'village', x: 11, y: 17, through: true };
    }
    if (s.map === 'field') {
      if (weak && s.gold >= 10) return { map: 'field', x: 20, y: 0, through: true };
      if (avgLevel < 5) return { grind: true };
      return { map: 'field', x: 33, y: 27, through: true };
    }
    if (s.map === 'shrine') {
      if (weak && s.items.tonic === 0) return { map: 'shrine', x: 9, y: 20, through: true };
      return { map: 'shrine', x: 9, y: 4, through: true };
    }
    return null;
  }

  return function bot(s) {
    if (s.fade) return { held: 0 };
    if (s.dialog) {
      const d = s.dialog;
      if (
        d.choice &&
        d.page === d.pages.length - 1 &&
        d.chars >= d.pages[d.page].length &&
        d.choice.cursor !== 0
      )
        return tap(B.Up);
      return tap(B.A);
    }
    if (s.scene === 'title' || s.scene === 'ending' || s.scene === 'gameover') return tap(B.Start);
    if (s.scene === 'battle') return battle(s);
    if (s.menu.open) return tap(B.B);
    const p = s.player;
    if (p.moving) {
      // Arriving this frame: the held direction decides the next step already.
      if (p.moveT + 2 < 16) return { held: [B.Down, B.Up, B.Left, B.Right][p.facing] };
      const ahead = {
        ...s,
        player: { ...p, x: p.x + DIRS[p.facing][0], y: p.y + DIRS[p.facing][1], moving: false },
      };
      const next = walk(ahead);
      return next.edges ? { held: 0 } : next;
    }
    return walk(s);
  };

  function walk(s) {
    const g = goal(s);
    if (!g) return { held: 0 };
    if (g.grind) {
      // Pace the tall grass west of the bridge path (rows 2-8).
      const here = tileName(mapOf(s), s.player.x, s.player.y);
      if (here !== 'tallGrass') {
        const d = pathStep(s, 6, 3);
        return d === null ? { held: 0 } : hold(DIRS[d][2]);
      }
      const dirs = [B.Left, B.Right];
      const [dx] = wanderDir ? [1] : [-1];
      if (tileName(mapOf(s), s.player.x + dx, s.player.y) !== 'tallGrass') wanderDir ^= 1;
      return hold(dirs[wanderDir]);
    }
    if (g.map === s.map) {
      const d = pathStep(s, g.x, g.y, g.through);
      if (d !== null) return hold(DIRS[d][2]);
      if (g.face !== undefined) {
        if (s.player.facing !== g.face) return hold([B.Down, B.Up, B.Left, B.Right][g.face]);
        return tap(B.A);
      }
    }
    return { held: 0 };
  }
}

export { createBot, pathStep };
