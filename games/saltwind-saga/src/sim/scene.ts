// Scene changes: fades (and the mosaic swirl into battle), and entering the next scene.
import { MAPS } from '../content/maps.js';
import { TEXT } from '../content/data.js';
import { Next, State } from './state.js';
import { placeWanderers } from './world.js';
import { startBattle } from './battle.js';
import { say } from './dialog.js';

const FADE_FRAMES = 20,
  MOSAIC_FRAMES = 36;

function startFade(s: State, next: Next, mosaic = false) {
  s.fade = { out: true, t: 0, frames: mosaic ? MOSAIC_FRAMES : FADE_FRAMES, mosaic, next };
}

function enter(s: State, next: Next) {
  s.sceneT = 0;
  switch (next.scene) {
    case 'field':
      s.scene = 'field';
      s.map = next.map;
      s.player = { x: next.x, y: next.y, facing: next.facing, moving: false, moveT: 0, walk: 0 };
      s.wanderers = placeWanderers(next.map);
      s.music = MAPS[next.map].music;
      s.battle = null;
      break;
    case 'backToField':
      s.scene = 'field';
      s.music = MAPS[s.map].music;
      s.battle = null;
      break;
    case 'battle':
      s.scene = 'battle';
      startBattle(s, next.group, next.boss);
      break;
    case 'title':
      s.scene = 'title';
      s.music = 'title';
      s.battle = null;
      s.dialog = null;
      break;
    case 'ending':
      s.scene = 'ending';
      s.music = 'ending';
      s.battle = null;
      s.credits = 0;
      say(s, TEXT.ending, 'endingNext');
      break;
    case 'gameover':
      s.scene = 'gameover';
      s.music = 'gameover';
      s.battle = null;
      say(s, TEXT.gameOver, 'gameOver');
      break;
  }
}

// Advances a running fade. Returns true while it holds the game.
function updateFade(s: State): boolean {
  const f = s.fade;
  if (!f) return false;
  f.t++;
  if (f.t < f.frames) return true;
  if (f.out && f.next) {
    enter(s, f.next);
    s.fade = { out: false, t: 0, frames: FADE_FRAMES, mosaic: false, next: null };
    return true;
  }
  s.fade = null;
  return false;
}

// Picture level 0..15 and mosaic size 1..16 for the present layer.
function fadeLevels(s: State): { brightness: number; mosaic: number } {
  const f = s.fade;
  if (!f) return { brightness: 15, mosaic: 1 };
  const k = Math.min(f.t, f.frames) / f.frames;
  const shown = f.out ? 1 - k : k;
  if (f.mosaic) {
    // Pixelate first, then darken in the last third.
    const mosaic = 1 + Math.floor(Math.min(1, k * 1.5) * 15);
    return { brightness: k < 2 / 3 ? 15 : Math.round(15 * (1 - k) * 3), mosaic };
  }
  return { brightness: Math.round(15 * shown), mosaic: 1 };
}

export { FADE_FRAMES, startFade, enter, updateFade, fadeLevels };
