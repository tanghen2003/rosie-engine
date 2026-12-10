// The climber: running, buffered and variable-height jumps, one-way ledge landings.
import { FrameInput } from '@rosie-engine/core';
import { NES_PAD } from '@rosie-engine/nes';
import { PLAYER, SUB } from '../content/tuning.js';
import { Ledge, PLATFORM_GAP, TILE, Tower, WALL_LEFT, WALL_RIGHT } from './tower.js';
import { GameEvent, PX, State } from './state.js';

const X_MIN = PX(WALL_LEFT * TILE);
const X_MAX = PX((WALL_RIGHT + 1) * TILE - PLAYER.width);

// Is there a ledge under feet at this exact height (sub)? Checks both foot columns.
function solidUnder(tower: Tower, s: State, feet: number): boolean {
  if (feet % PX(TILE) !== 0) return false;
  const row = feet / PX(TILE);
  const px = Math.floor(s.player.x / SUB);
  return (
    tower.ledgeAt(s.levelSeed, row, (px + 1) >> 3) !== Ledge.Empty ||
    tower.ledgeAt(s.levelSeed, row, (px + 6) >> 3) !== Ledge.Empty
  );
}

function run(s: State, input: FrameInput) {
  const p = s.player;
  const dir = NES_PAD.axis(input, 'Left', 'Right');
  const where = p.onGround ? 'ground' : 'air';
  if (dir) {
    p.vx = Math.max(-PLAYER.runMax, Math.min(PLAYER.runMax, p.vx + dir * PLAYER.runAccel[where]));
    p.facingLeft = dir < 0;
  } else if (p.vx > 0) p.vx = Math.max(0, p.vx - PLAYER.runFriction[where]);
  else p.vx = Math.min(0, p.vx + PLAYER.runFriction[where]);
}

function jump(s: State, input: FrameInput, events: GameEvent[]) {
  const p = s.player;
  p.jumpBuffer = NES_PAD.pressed(input, 'A')
    ? PLAYER.jumpBufferFrames
    : Math.max(0, p.jumpBuffer - 1);
  if (p.jumpBuffer && (p.onGround || p.coyote)) {
    p.vy = -PLAYER.jumpSpeed;
    p.onGround = false;
    p.jumpBuffer = p.coyote = 0;
    events.push({ type: 'jump' });
  }
  if (!NES_PAD.held(input, 'A') && p.vy < -PLAYER.jumpCut) p.vy = -PLAYER.jumpCut;
}

function fallAndLand(tower: Tower, s: State) {
  const p = s.player;
  if (p.onGround) {
    if (!solidUnder(tower, s, p.y)) {
      p.onGround = false;
      p.coyote = PLAYER.coyoteFrames;
    }
  } else if (p.coyote) p.coyote--;
  if (p.onGround) return;
  p.vy = Math.min(PLAYER.maxFall, p.vy + PLAYER.gravity);
  const prev = p.y;
  p.y += p.vy;
  if (p.vy <= 0) return;
  // One-way ledges: land on the first platform top crossed this frame.
  const step = PX(PLATFORM_GAP);
  for (let top = Math.ceil((prev + 1) / step) * step; top <= p.y; top += step)
    if (solidUnder(tower, s, top)) {
      p.y = top;
      p.vy = 0;
      p.onGround = true;
      return;
    }
}

// One frame of player movement during play.
function movePlayer(tower: Tower, s: State, input: FrameInput, events: GameEvent[]) {
  const p = s.player;
  run(s, input);
  jump(s, input, events);
  p.x = Math.max(X_MIN, Math.min(X_MAX, p.x + p.vx));
  fallAndLand(tower, s);
  p.walk = p.onGround && p.vx !== 0 ? p.walk + 1 : 0;
  s.height = Math.max(s.height, Math.floor(-p.y / PX(TILE)));
}

// After falling: no control, just gravity.
function tumble(s: State) {
  const p = s.player;
  p.vy = Math.min(PLAYER.maxFall, p.vy + PLAYER.gravity);
  p.y += p.vy;
}

export { X_MIN, X_MAX, solidUnder, movePlayer, tumble };
