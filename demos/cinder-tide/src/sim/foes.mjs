// @ts-check
// The small foes: the stage script queues them, each flies its path and fires on its own
// schedule, and the ones that leave the picture are dropped. Items drift left and bob.
import { fixedSin } from '@rosie-engine/core';
import { FOES, SUB, VIEW } from '../content/tuning.mjs';
import { WAVES } from '../content/stage.mjs';
import { fan, ring } from './fire.mjs';
import { random } from './state.mjs';

/** @typedef {import('./state.mjs').State} State */
/** @typedef {import('./state.mjs').Foe} Foe */

// Queues the waves whose time has come, then lets out the queued foes that are due.
/** @param {State} s */
function spawnFoes(s) {
  while (s.next < WAVES.length && WAVES[s.next][0] <= s.t) {
    const [at, kind, path, y, count, gap, item] = WAVES[s.next++];
    for (let i = 0; i < count; i++)
      s.queue.push({ at: at + i * gap, kind, path, y, item: i === count - 1 ? item : '' });
  }
  s.queue = s.queue.filter((q) => {
    if (q.at > s.t) return true;
    const kind = /** @type {keyof typeof FOES} */ (q.kind);
    s.foes.push({
      kind: q.kind,
      path: q.path,
      x: (VIEW.w + 20) * SUB,
      y: q.y * SUB,
      y0: q.y * SUB,
      hp: FOES[kind].hp,
      age: 0,
      item: q.item,
      flash: 0,
    });
    return false;
  });
}

const HALF = (VIEW.h >> 1) * SUB;
// Moves a foe one frame along its path.
/** @param {Foe} f */
function fly(f) {
  const a = f.age;
  if (f.path === 'wave') {
    f.x -= 32;
    f.y = f.y0 + ((fixedSin(a * 28) * 24 * SUB) >> 16);
  } else if (f.path === 'line') f.x -= 18;
  else if (f.path === 'rise') {
    f.x -= 30;
    f.y += f.y0 > HALF ? -16 : 16;
  } else if (f.path === 'sail') {
    f.x -= 12;
    f.y = f.y0 + ((fixedSin(a * 40) * SUB) >> 16);
  } else if (a < 56)
    f.x -= 60 - a; // swoop: in fast, slowing to a stop
  else if (a > 110) {
    f.x -= 40;
    f.y += f.y0 > HALF ? 20 : -20;
  }
}

// Fires when the foe's schedule says so, while it is well inside the picture.
/** @param {State} s @param {Foe} f */
function fire(s, f) {
  const a = f.age;
  if (f.x > (VIEW.w - 16) * SUB || f.x < 40 * SUB) return;
  if (f.kind === 'dart' && a === 50 && random(s) % 3 === 0) fan(s, f.x, f.y, 1, 0);
  else if (f.kind === 'moth' && a === 64) fan(s, f.x, f.y, 3, 200);
  else if (f.kind === 'kite' && (a === 90 || a === 230)) ring(s, f.x, f.y, 10, a * 8);
  else if (f.kind === 'barge' && a % 90 === 40) fan(s, f.x - 10 * SUB, f.y - 6 * SUB, 3, 260, 36);
}

/** @param {State} s */
function moveFoes(s) {
  s.foes = s.foes.filter((f) => {
    f.age++;
    if (f.flash > 0) f.flash--;
    fly(f);
    fire(s, f);
    return f.x > -32 * SUB && f.y > -32 * SUB && f.y < (VIEW.h + 32) * SUB;
  });
}

/** @param {State} s */
function moveItems(s) {
  s.items = s.items.filter((it) => {
    it.age++;
    it.x -= it.x > 200 * SUB ? 14 : 8;
    it.y += (fixedSin(it.age * 48) * 12) >> 16;
    return it.x > -16 * SUB;
  });
}

export { spawnFoes, moveFoes, moveItems };
