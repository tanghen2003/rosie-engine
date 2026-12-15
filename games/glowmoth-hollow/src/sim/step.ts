// One frame of rules. Integer maths only: positions and speeds in 1/16 pixel.
import { FrameInput, frameEdgeMasks } from '@rosie-engine/core';
import { Rect2d, boxesOverlap, followCamera, moveBox } from '@rosie-engine/core/world2d';
import { LEVEL } from '../content/level.js';
import { PAD } from './input.js';
import {
  BEETLE_H,
  BEETLE_W,
  GameEvent,
  HERO_H,
  HERO_W,
  Hero,
  State,
  SUB,
  newHero,
  newRun,
} from './state.js';
import { TILE, WORLD_H, WORLD_W, solidAt, solidBox, spikeBox } from './world.js';

const RUN_ACCEL = 5,
  AIR_ACCEL = 4,
  FRICTION = 6,
  MAX_RUN = 24,
  GRAVITY = 6,
  MAX_FALL = 72,
  JUMP = -90,
  JUMP_CUT = -32,
  BOUNCE = -64,
  COYOTE = 5,
  BUFFER = 6,
  DEATH_PAUSE = 48,
  BEETLE_SPEED = 8,
  CLEAR_WAIT = 90;

const toward = (v: number, target: number, step: number) =>
  v < target ? Math.min(target, v + step) : Math.max(target, v - step);

function step(s: State, input: FrameInput): GameEvent[] {
  const held = input.held;
  const pressed = ((held & ~s.prev) | frameEdgeMasks(input).pressed) >>> 0;
  s.prev = held;
  const go = (pressed & (PAD.bit('Start') | PAD.bit('A'))) !== 0;
  s.t++;
  if (s.scene === 'title') {
    if (!go) return [];
    Object.assign(s, newRun(s.best));
    return [{ type: 'start' }];
  }
  if (s.scene === 'clear') {
    if (!go || s.t < CLEAR_WAIT) return [];
    s.scene = 'title';
    s.t = 0;
    return [{ type: 'title' }];
  }
  const events: GameEvent[] = [];
  s.time++;
  const h = s.hero;
  if (h.dead > 0) {
    if (--h.dead === 0) {
      s.hero = newHero(s.checkpoint);
      followCamera(s.camera, (s.hero.x >> 4) + 5, 0, { bounds: BOUNDS });
    }
    return events;
  }
  moveHero(h, held, pressed, events);
  moveBeetles(s, events);
  if (h.dead === 0) touchThings(s, events);
  followCamera(s.camera, (h.x >> 4) + (HERO_W >> 1), 0, {
    deadZone: { x: 104, y: 0, w: 32, h: 0 },
    bounds: BOUNDS,
    lerp: 96,
  });
  return events;
}

const BOUNDS = { x: 0, y: 0, w: WORLD_W, h: WORLD_H };

// The pixels the hero covers.
const heroBox = (h: Hero): Rect2d => ({ x: h.x >> 4, y: h.y >> 4, w: HERO_W, h: HERO_H });
const tileBox = (col: number, row: number): Rect2d => ({
  x: col * TILE,
  y: row * TILE,
  w: TILE,
  h: TILE,
});

function moveHero(h: Hero, held: number, pressed: number, events: GameEvent[]): void {
  const dir = PAD.axis(held, 'Left', 'Right');
  if (dir) h.facing = dir;
  const accel = h.onGround ? RUN_ACCEL : AIR_ACCEL;
  h.vx = dir ? toward(h.vx, dir * MAX_RUN, accel) : toward(h.vx, 0, h.onGround ? FRICTION : 1);
  // Jumps: pressed a little early (buffer) or a little late (coyote) still count.
  h.buffer = pressed & PAD.bit('A') ? BUFFER : Math.max(0, h.buffer - 1);
  h.coyote = h.onGround ? COYOTE : Math.max(0, h.coyote - 1);
  if (h.buffer && h.coyote) {
    h.vy = JUMP;
    h.buffer = h.coyote = 0;
    h.rising = true;
    events.push({ type: 'jump' });
  }
  if (h.rising && !(held & PAD.bit('A'))) {
    h.rising = false;
    h.vy = Math.max(h.vy, JUMP_CUT);
  }
  if (h.vy >= 0) h.rising = false;
  h.vy = Math.min(MAX_FALL, h.vy + GRAVITY);
  // Positions keep 1/16 pixels; walls stop the whole-pixel box.
  const box = heroBox(h);
  const hit = moveBox(box, ((h.x + h.vx) >> 4) - box.x, ((h.y + h.vy) >> 4) - box.y, TILE, solidAt);
  h.x = hit.x ? box.x * SUB : h.x + h.vx;
  h.y = hit.y ? box.y * SUB : h.y + h.vy;
  if (hit.x) h.vx = 0;
  if (hit.y) h.vy = 0;
  h.onGround = hit.y > 0;
  // Standing still on the ground moves less than a pixel a frame, so look one pixel down.
  if (h.vy >= 0 && !h.onGround) h.onGround = solidBox({ ...box, y: box.y + 1 });
  h.anim++;
}

function die(s: State, events: GameEvent[]): void {
  s.hero.dead = DEATH_PAUSE;
  s.hero.vx = 0;
  s.hero.vy = JUMP;
  s.deaths++;
  events.push({ type: 'die' });
}

function moveBeetles(s: State, events: GameEvent[]): void {
  const h = s.hero;
  for (const b of s.beetles) {
    if (!b.alive) {
      if (b.squash > 0) b.squash--;
      continue;
    }
    // Turn at a wall or at the edge of the ground ahead.
    const bx = b.x >> 4,
      by = b.y >> 4;
    const front = b.dir > 0 ? bx + BEETLE_W : bx - 1;
    const tx = Math.floor(front / TILE),
      ty = Math.floor(by / TILE);
    if (solidAt(tx, ty) || !solidAt(tx, ty + 1)) b.dir = b.dir > 0 ? -1 : 1;
    else b.x += b.dir * BEETLE_SPEED;
    // The moth stomps a beetle by coming down on it; any other touch hurts.
    const hero = heroBox(h);
    if (!boxesOverlap(hero, { x: b.x >> 4, y: by, w: BEETLE_W, h: BEETLE_H })) continue;
    if (h.vy > 0 && hero.y + HERO_H - by <= 6) {
      b.alive = false;
      b.squash = 30;
      h.vy = BOUNCE;
      h.rising = false;
      events.push({ type: 'stomp' });
    } else {
      die(s, events);
      return;
    }
  }
}

function touchThings(s: State, events: GameEvent[]): void {
  const h = s.hero;
  const hero = heroBox(h);
  const feet = { x: hero.x + 1, y: hero.y + 1, w: HERO_W - 2, h: HERO_H - 1 };
  if (hero.y > WORLD_H || spikeBox(feet)) return die(s, events);
  LEVEL.seeds.forEach(([col, row], i) => {
    if (s.seeds[i] || !boxesOverlap(hero, tileBox(col!, row!))) return;
    s.seeds[i] = true;
    s.taken++;
    events.push({ type: 'seed', index: i });
  });
  for (let i = s.checkpoint + 1; i < LEVEL.checkpoints.length; i++)
    if (hero.x >= LEVEL.checkpoints[i]! * TILE) {
      s.checkpoint = i;
      events.push({ type: 'checkpoint', index: i });
    }
  const [dc, dr] = LEVEL.door;
  if (boxesOverlap(hero, { x: dc! * TILE, y: dr! * TILE - 24, w: 16, h: 24 })) {
    s.scene = 'clear';
    s.t = 0;
    s.best = s.best ? Math.min(s.best, s.time) : s.time;
    events.push({ type: 'clear', time: s.time });
  }
}

export { step };
