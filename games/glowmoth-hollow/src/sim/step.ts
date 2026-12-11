// One frame of rules. Integer maths only: positions and speeds in 1/16 pixel.
import { FrameInput, frameEdgeMasks } from '@rosie-engine/core';
import { followCamera } from '@rosie-engine/render2d';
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
import { TILE, WORLD_H, WORLD_W, overlap, solidAt, solidBox, spikeBox } from './world.js';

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
  // Move one axis at a time and stop at solid tiles.
  h.x += h.vx;
  let px = h.x >> 4;
  const py = h.y >> 4;
  if (solidBox(px, py, HERO_W, HERO_H)) {
    px =
      h.vx > 0
        ? Math.floor((px + HERO_W) / TILE) * TILE - HERO_W
        : (Math.floor(px / TILE) + 1) * TILE;
    h.x = px * SUB;
    h.vx = 0;
  }
  h.y += h.vy;
  let qy = h.y >> 4;
  h.onGround = false;
  if (solidBox(px, qy, HERO_W, HERO_H)) {
    if (h.vy > 0) {
      qy = Math.floor((qy + HERO_H) / TILE) * TILE - HERO_H;
      h.onGround = true;
    } else qy = (Math.floor(qy / TILE) + 1) * TILE;
    h.y = qy * SUB;
    h.vy = 0;
  }
  // Standing still on the ground moves less than a pixel a frame, so look one pixel down.
  if (h.vy >= 0 && !h.onGround) h.onGround = solidBox(px, qy + 1, HERO_W, HERO_H);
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
    const hx = h.x >> 4,
      hy = h.y >> 4;
    if (!overlap(hx, hy, HERO_W, HERO_H, b.x >> 4, by, BEETLE_W, BEETLE_H)) continue;
    if (h.vy > 0 && hy + HERO_H - by <= 6) {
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
  const hx = h.x >> 4,
    hy = h.y >> 4;
  if (hy > WORLD_H || spikeBox(hx + 1, hy + 1, HERO_W - 2, HERO_H - 1)) return die(s, events);
  LEVEL.seeds.forEach(([col, row], i) => {
    if (s.seeds[i] || !overlap(hx, hy, HERO_W, HERO_H, col! * TILE, row! * TILE, TILE, TILE))
      return;
    s.seeds[i] = true;
    s.taken++;
    events.push({ type: 'seed', index: i });
  });
  for (let i = s.checkpoint + 1; i < LEVEL.checkpoints.length; i++)
    if (hx >= LEVEL.checkpoints[i]! * TILE) {
      s.checkpoint = i;
      events.push({ type: 'checkpoint', index: i });
    }
  const [dc, dr] = LEVEL.door;
  if (overlap(hx, hy, HERO_W, HERO_H, dc! * TILE, dr! * TILE - 24, 16, 24)) {
    s.scene = 'clear';
    s.t = 0;
    s.best = s.best ? Math.min(s.best, s.time) : s.time;
    events.push({ type: 'clear', time: s.time });
  }
}

export { step };
