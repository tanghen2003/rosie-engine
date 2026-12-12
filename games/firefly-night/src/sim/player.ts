// The child: running, buffered and variable-height jumps, landing on flat ground.
import { FrameInput } from '@rosie-engine/core';
import { NES_PAD } from '@rosie-engine/nes';
import { PLAYER, SCREEN } from '../content/tuning.js';
import { GameEvent, PX, State } from './state.js';

const GROUND = PX(SCREEN.groundY);

function run(s: State, input: FrameInput) {
  const p = s.player;
  const dir = NES_PAD.axis(input, 'Left', 'Right');
  const where = p.onGround ? 'ground' : 'air';
  if (dir) {
    p.vx = Math.max(-PLAYER.runMax, Math.min(PLAYER.runMax, p.vx + dir * PLAYER.runAccel[where]));
    p.facingLeft = dir < 0;
  } else if (p.vx > 0) p.vx = Math.max(0, p.vx - PLAYER.runFriction[where]);
  else p.vx = Math.min(0, p.vx + PLAYER.runFriction[where]);
  p.x = Math.max(PX(PLAYER.minX), Math.min(PX(PLAYER.maxX), p.x + p.vx));
  if (p.x === PX(PLAYER.minX) || p.x === PX(PLAYER.maxX)) p.vx = 0;
  p.walk = p.onGround && p.vx !== 0 ? p.walk + 1 : 0;
}

function jump(s: State, input: FrameInput, events: GameEvent[]) {
  const p = s.player;
  p.jumpBuffer = NES_PAD.pressed(input, 'A')
    ? PLAYER.jumpBufferFrames
    : Math.max(0, p.jumpBuffer - 1);
  if (p.jumpBuffer && p.onGround) {
    p.vy = -PLAYER.jumpSpeed;
    p.onGround = false;
    p.jumpBuffer = 0;
    events.push({ type: 'jump' });
  }
  // Letting go early makes a short hop.
  if (!NES_PAD.held(input, 'A') && p.vy < -PLAYER.jumpCut) p.vy = -PLAYER.jumpCut;
}

function fall(s: State) {
  const p = s.player;
  if (p.onGround) return;
  p.vy = Math.min(PLAYER.maxFall, p.vy + PLAYER.gravity);
  p.y += p.vy;
  if (p.y >= GROUND) {
    p.y = GROUND;
    p.vy = 0;
    p.onGround = true;
  }
}

function movePlayer(s: State, input: FrameInput, events: GameEvent[]) {
  if (s.player.safe) s.player.safe--;
  run(s, input);
  jump(s, input, events);
  fall(s);
}

// The player's catch box in pixels: [left, top, right, bottom), right and bottom exclusive.
// Facing left, the sprite is mirrored, so the box is too.
function catchBox(s: State): [number, number, number, number] {
  const b = PLAYER.catchBox;
  const left = Math.floor(s.player.x / PX(1)),
    top = Math.floor(s.player.y / PX(1)) - PLAYER.size;
  const [l, r] = s.player.facingLeft
    ? [PLAYER.size - b.right, PLAYER.size - b.left]
    : [b.left, b.right];
  return [left + l, top + b.top, left + r, top + b.bottom];
}

export { movePlayer, catchBox, GROUND };
