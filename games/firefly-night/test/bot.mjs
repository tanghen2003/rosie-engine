// A bot that plays Firefly Night: it starts the night, runs under the nearest firefly and
// jumps when one is low enough to reach. Used by the game tests (and later the media).
import { NES_BUTTON } from '@rosie-engine/nes';

const { A, Left, Right, Start } = NES_BUTTON;
const SUB = 256;

function nearestFly(state) {
  const f = state.flies.fields;
  const px = state.player.x / SUB + 8;
  let best = -1,
    dist = Infinity;
  state.flies.forEachActive(0, state.flies.capacity - 1, (i) => {
    const d = Math.abs(f.x[i] / SUB + 4 - px) + (f.y[i] / SUB < 120 ? 64 : 0);
    if (d < dist) ((dist = d), (best = i));
  });
  return best;
}

function bot(state, frame) {
  if (state.phase !== 1)
    return frame % 20 === 0 ? { held: Start, edges: [{ button: Start, down: true }] } : { held: 0 };
  const i = nearestFly(state);
  if (i < 0) return { held: 0 };
  const f = state.flies.fields,
    p = state.player;
  const dx = f.x[i] / SUB + 4 - (p.x / SUB + 8);
  let held = Math.abs(dx) > 4 ? (dx < 0 ? Left : Right) : 0;
  const high = p.y / SUB - f.y[i] / SUB;
  const jump = p.onGround && Math.abs(dx) < 20 && high > 20 && high < 90;
  if (jump || p.vy < 0) held |= A;
  return jump ? { held, edges: [{ button: A, down: true }] } : { held };
}

export { bot };
