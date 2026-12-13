// A bot that plays Cinder Tide from the title to the stage clear. It holds Fire, and
// each frame tries the nine stick directions on copies of the state (the game is
// deterministic, so a copy shows exactly what will happen): each is held a moment, then
// the glider stays put a moment. Moves that lose the glider are out, the earliest loss
// worst; among the rest it prefers lining up with its target (an item, the boss, the
// nearest foe) and keeping clear of bullets. With every move lost it drops a bomb. When
// nothing is near it just steers to the target, which keeps it fast.
import { PAD } from '../src/sim/pad.mjs';
import { step } from '../src/sim/step.mjs';
import { laserStage } from '../src/sim/bosses.mjs';
import { SUB } from '../src/content/tuning.mjs';

const FIRE = PAD.bit('Fire');
const DIRS = [0, 1, 2, 4, 8, 1 | 4, 1 | 8, 2 | 4, 2 | 8]; // none, up, down, left, right, diagonals
const HOLD = 10,
  STAY = 10,
  NEAR = 96 * SUB;

const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

// Where the bot wants to be: an item, or in line with what it should shoot.
function target(s) {
  const p = s.player;
  if (s.items.length) return { x: Math.max(40 * SUB, s.items[0].x - 20 * SUB), y: s.items[0].y };
  const b = s.boss;
  if (b && !b.dying) return { x: 60 * SUB, y: b.y };
  let best = null;
  for (const f of s.foes) if (f.x > p.x + 16 * SUB && (!best || f.x < best.x)) best = f;
  return { x: 60 * SUB, y: best ? best.y : 120 * SUB };
}

function busy(s) {
  const p = s.player;
  if (s.boss && laserStage(s.boss)) return true;
  return s.bullets.some((b) => dist(b, p) < NEAR) || s.foes.some((f) => dist(f, p) < NEAR);
}

// The loss frame (0 = none) and closeness to bullets after trying `dir`.
function trial(state, dir) {
  const s = structuredClone(state),
    lives = s.lives;
  for (let k = 1; k <= HOLD + STAY; k++) {
    step(s, { held: FIRE | (k <= HOLD ? dir : 0), edges: [] });
    if (s.lives < lives || s.phase !== 'play') return { lost: s.lives < lives ? k : 0, s };
  }
  return { lost: 0, s };
}

function score(state, dir, goal) {
  const { lost, s } = trial(state, dir);
  if (lost) return -1e9 + lost * 1e6;
  const p = s.player;
  let near = 0;
  for (const b of s.bullets) {
    const d = dist(b, p) >> 4;
    if (d < 40) near += (40 - d) * (40 - d);
  }
  return -Math.abs(p.y - goal.y) / 8 - Math.abs(p.x - goal.x) / 16 - near;
}

function steer(s, goal) {
  const p = s.player;
  let held = FIRE;
  if (goal.y < p.y - 2 * SUB) held |= 1;
  else if (goal.y > p.y + 2 * SUB) held |= 2;
  if (goal.x < p.x - 4 * SUB) held |= 4;
  else if (goal.x > p.x + 4 * SUB) held |= 8;
  return held;
}

function createBot() {
  let prev = 0;
  const frame = (held) => {
    const edges = [];
    for (let b = 1; b <= 64; b <<= 1)
      if ((held ^ prev) & b) edges.push({ button: b, down: !!(held & b) });
    prev = held;
    return { held, edges };
  };
  const bot = (s) => {
    if (s.phase === 'title' || s.phase === 'continue')
      return frame(s.frame % 8 === 4 ? PAD.bit('Start') : 0);
    if (s.phase !== 'play' || s.player.dead) return frame(s.phase === 'play' ? FIRE : 0);
    const goal = target(s);
    if (!busy(s)) return frame(steer(s, goal));
    let best = -Infinity,
      pick = 0;
    for (const d of DIRS) {
      const v = score(s, d, goal);
      if (v > best) [best, pick] = [v, d];
    }
    if (best < -1e8 && s.bombs > 0 && !s.player.inv) return frame(FIRE | PAD.bit('Bomb'));
    return frame(FIRE | pick);
  };
  return bot;
}

export { createBot };
