// @ts-check
// Everything that moves, drawn from the state: shadows (the sprite flattened in one grey,
// subtracted from the sea), barges on the water, items, foes (a white silhouette when hit), the bosses as turned and scaled
// sprites, the glider's shots added, the glider, enemy bullets, explosions as added glows
// that grow and fade, the Tidewarden's laser, the lance and the bomb's blast.
import { fixedSin } from '@rosie-engine/core';
import { rgb15, sprite } from '@rosie-engine/poly';
import { VIEW } from '../content/tuning.mjs';
import { ENTER, laserStage } from '../sim/bosses.mjs';
import { blastLife } from '../sim/fire.mjs';
import { ART } from './art.mjs';
import { mix, quad } from './draw.mjs';

/** @typedef {import('@rosie-engine/poly').Framebuffer15} Framebuffer15 */
/** @typedef {import('../sim/state.mjs').State} State */
/** @typedef {import('../sim/state.mjs').Boss} Boss */

const px = (/** @type {number} */ v) => v >> 4;
const WHITE = [255, 255, 255];
// A hit flash: the sprite as one white silhouette.
const FLASH = rgb15(240, 240, 240);
// Shadow greys (subtracted): small craft, then the bosses' deeper shadows.
const SHADE = rgb15(72, 72, 64),
  DEEP = rgb15(48, 48, 40);

// Where a flying thing's shadow falls on the sea, or -1 above the horizon.
const shadowY = (/** @type {number} */ y) => {
  const sy = VIEW.h - 4 - Math.trunc((VIEW.h - 4 - y) / 3);
  return sy > VIEW.horizon + 4 ? sy : -1;
};

/** @param {Framebuffer15} fb @param {State} s */
function shadows(fb, s) {
  const cast = (
    /** @type {import('@rosie-engine/poly').PolyTexture} */ tex,
    /** @type {number} */ x,
    /** @type {number} */ y,
    /** @type {number} */ scale,
    /** @type {number} */ grey,
  ) => {
    const sy = shadowY(y);
    if (sy >= 0)
      quad(fb, tex, x, sy, 0, scale, undefined, 'subtract', { fill: grey, scaleY: scale >> 1 });
  };
  const p = s.player;
  if (s.phase === 'play' && !p.dead) cast(ART.wren, px(p.x) + 10, px(p.y), 256, SHADE);
  for (const f of s.foes) if (f.kind === 'kite') cast(ART.kite, px(f.x) + 10, px(f.y), 256, SHADE);
  const b = s.boss;
  if (b)
    cast(b.kind === 'warden' ? ART.warden : ART.spindle, px(b.x) + 16, px(b.y) + 20, 200, DEEP);
}

/** @param {Framebuffer15} fb @param {State} s @param {boolean} sea */
function foes(fb, s, sea) {
  for (const f of s.foes) {
    if ((f.kind === 'barge') !== sea) continue;
    const tex = /** @type {any} */ (ART)[f.kind],
      x = px(f.x) - (tex.w >> 1),
      y = px(f.y) - (tex.h >> 1);
    sprite(fb, tex, x, y, { fill: f.flash ? FLASH : undefined });
  }
}

/** @param {Framebuffer15} fb @param {State} s */
function items(fb, s) {
  for (const it of s.items) {
    const x = px(it.x),
      y = px(it.y);
    quad(fb, ART.glow, x, y, 0, 200 + ((fixedSin(it.age * 96) * 40) >> 16), [90, 70, 40], 'add');
    sprite(fb, it.kind === 'P' ? ART.itemP : ART.itemB, x - 8, y - 8);
  }
}

/** @param {Framebuffer15} fb @param {Boss} b */
function warden(fb, b) {
  const sc = b.age < ENTER.warden ? 128 + Math.trunc((b.age * 128) / ENTER.warden) : 256,
    shake = b.dying ? ((b.dying * 7) % 5) - 2 : 0,
    x = px(b.x) + shake,
    y = px(b.y);
  const tint = sc < 256 ? [sc >> 1, sc >> 1, sc >> 1] : undefined,
    flash = b.flash ? { fill: FLASH } : undefined;
  b.arms.forEach((arm, i) => {
    if (arm.hp <= 0) return;
    const jx = x - ((6 * sc) >> 8),
      jy = y + (((i ? 46 : -46) * sc) >> 8),
      cx = jx + ((fixedSin(arm.angle + 1024) * 9) >> 16),
      cy = jy + ((fixedSin(arm.angle) * 9) >> 16);
    quad(fb, ART.arm, cx, cy, arm.angle, sc, tint, undefined, arm.flash ? { fill: FLASH } : flash);
  });
  quad(fb, ART.warden, x, y, (fixedSin(b.age * 6) * 40) >> 16, sc, tint, undefined, flash);
}

/** @param {Framebuffer15} fb @param {Boss} b */
function laser(fb, b) {
  const stage = laserStage(b),
    x = px(b.x) - 34,
    y = px(b.ly);
  if (stage === 1 && (b.laser >> 2) & 1) mix(fb, 0, y, x, 1, [255, 80, 60], 'add');
  if (stage !== 2) return;
  const j = (b.laser & 3) - 1;
  mix(fb, 0, y - 8 - j, x, 17 + 2 * j, [120, 30, 20], 'add');
  mix(fb, 0, y - 4, x, 9, [200, 120, 60], 'add');
  mix(fb, 0, y - 1, x, 3, WHITE, 'add');
  quad(fb, ART.glow, x, y, 0, 400 + j * 30, [255, 200, 160], 'add');
}

/** @param {Framebuffer15} fb @param {State} s */
function boss(fb, s) {
  const b = s.boss;
  if (!b) return;
  if (b.dying && (b.dying >> 1) & 1 && b.dying < 40) return;
  if (b.kind === 'spindle')
    quad(fb, ART.spindle, px(b.x), px(b.y), b.angle, 512, undefined, undefined, {
      fill: b.flash ? FLASH : undefined,
    });
  else warden(fb, b);
  laser(fb, b);
}

/** @param {Framebuffer15} fb @param {State} s */
function player(fb, s) {
  const p = s.player;
  if (s.phase !== 'play' || p.dead || (p.inv && (s.frame >> 2) & 1)) return;
  const x = px(p.x),
    y = px(p.y);
  quad(fb, ART.glow, x - 15, y - 1, 0, 90 + (s.frame & 3) * 12, [255, 160, 80], 'add');
  quad(fb, ART.wren, x, y, p.tilt * 14, 256);
  if (p.beam) {
    mix(fb, x + 14, y - 3, VIEW.w - x, 7, [40, 90, 140], 'add');
    mix(fb, x + 14, y - 1, VIEW.w - x, 3, [160, 230, 255], 'add');
  }
}

/** @param {Framebuffer15} fb @param {State} s */
function blasts(fb, s) {
  for (const b of s.blasts) {
    const life = blastLife(b.size),
      v = Math.trunc((230 * (life - b.age)) / life),
      sc = (b.age + 6) * b.size * 14;
    quad(fb, ART.glow, px(b.x), px(b.y), b.age * 40, sc, [v, (v * 3) >> 2, v >> 1], 'add');
    if (b.size > 1 && b.age < 12) quad(fb, ART.glow, px(b.x), px(b.y), 0, sc >> 1, WHITE, 'add');
  }
}

/** @param {Framebuffer15} fb @param {State} s */
function drawActors(fb, s) {
  shadows(fb, s);
  foes(fb, s, true);
  items(fb, s);
  foes(fb, s, false);
  boss(fb, s);
  for (const t of s.shots) sprite(fb, ART.shot, px(t.x) - 8, px(t.y) - 2, { semi: 'add' });
  player(fb, s);
  for (const b of s.bullets) sprite(fb, b.c ? ART.orbCyan : ART.orbPink, px(b.x) - 4, px(b.y) - 4);
  blasts(fb, s);
  if (s.bombT > 0) {
    const k = 60 - s.bombT;
    quad(
      fb,
      ART.glow,
      px(s.player.x),
      px(s.player.y),
      0,
      256 + k * 96,
      [s.bombT * 3, s.bombT * 2, s.bombT],
      'add',
    );
  }
}

export { drawActors };
