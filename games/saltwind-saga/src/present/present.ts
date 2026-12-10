// Draws a state onto the virtual SNES. Reads the state, never changes it.
import { HdmaWrite, LAYER, SnesConsole, VirtualSnesAudio, rgb15 } from '@rosie-engine/snes';
import { CREDITS } from '../content/data.js';
import { SFX_FRAMES } from '../content/sound.js';
import { GameEvent, State } from '../sim/state.js';
import { fadeLevels } from '../sim/scene.js';
import { Frame, textPalettes } from './frame.js';
import { DIGIT_COLORS, TITLE_LETTERS, spritePalette } from './assets.js';
import { drawField } from './field.js';
import { drawBattle, BATTLE_PAL } from './battle.js';
import { drawTitle } from './title.js';
import { loadBattle, mode1, uiOffset } from './console.js';
import { SpritePaletteName } from '../content/sprites.js';

// Big effects win over small ones; every effect plays on the last two voices.
const SFX_PRIORITY: Partial<Record<string, number>> = {
  cursor: 0,
  step: 0,
  confirm: 1,
  cancel: 1,
  buzzer: 1,
  door: 2,
  hit: 2,
  miss: 2,
  slash: 2,
  chest: 3,
  crit: 3,
  fire: 3,
  frost: 3,
  heal: 3,
  enemyDie: 3,
  flee: 3,
  partyDown: 4,
  inn: 5,
  encounter: 5,
  levelUp: 6,
  bell: 6,
};

function playAudio(audio: VirtualSnesAudio, s: State, events: readonly GameEvent[]) {
  audio.tick();
  const want = s.music;
  if (!want) {
    if (audio.music) audio.stopMusic();
  } else if (audio.music?.track !== want) audio.playMusic(want);
  for (const e of events)
    if (e.type === 'sfx')
      audio.playSfx({
        id: e.id,
        priority: SFX_PRIORITY[e.id] ?? 1,
        frames: Math.max(1, SFX_FRAMES[e.id]),
      });
}

function spritePalettes(c: SnesConsole, list: readonly (SpritePaletteName | number[])[]) {
  list.forEach((p, i) =>
    c.ppu.writeCgram(128 + i * 16, typeof p === 'string' ? spritePalette(p) : p),
  );
}

function drawDialog(s: State, f: Frame) {
  const d = s.dialog!;
  const text = d.pages[d.page]!.slice(0, d.chars);
  f.window(1, 20, 30, 7);
  f.print(3, 21, text);
  const done = d.chars >= d.pages[d.page]!.length;
  if (done && d.choice && d.page === d.pages.length - 1) {
    f.window(23, 14, 8, d.choice.options.length + 2);
    d.choice.options.forEach((o, i) => f.print(25, 15 + i, o, i === d.choice!.cursor ? 2 : 0));
    f.print(24, 15 + d.choice.cursor, '>', 2);
  } else if (done && (s.frame >> 4) & 1) f.print(29, 25, '>', 2);
}

function drawEnding(s: State, c: SnesConsole, f: Frame): HdmaWrite[] {
  const p = c.ppu;
  loadBattle(p, 'coast');
  p.mainScreen = LAYER.BG1 | LAYER.BG3;
  // Dawn: add a warm glow that grows over the scene, stronger toward the horizon.
  p.colorMath.layers = LAYER.BG1 | LAYER.BACKDROP;
  const glow = Math.min(16, s.sceneT >> 4);
  const hdma: HdmaWrite[] = [];
  for (let line = 0; line < 144; line += 4) {
    const k = Math.max(0, glow - Math.abs(line - 70) / 6) | 0;
    hdma.push({ line, target: 'fixedColor', color: rgb15(k * 6, k * 3, k) });
  }
  if (!s.dialog) {
    // Credits rise from the bottom over the lower screen.
    const y0 = Math.max(19, 28 - (s.credits >> 3));
    CREDITS.forEach((line, i) =>
      f.print(16 - (line.length >> 1), y0 + i, line, i === 0 ? 2 : 0, false),
    );
    if (s.credits > 150 && (s.frame >> 5) & 1) f.print(10, 27, 'Press Start', 3, false);
  }
  return hdma;
}

function present(s: State, events: readonly GameEvent[], c: SnesConsole) {
  const p = c.ppu;
  playAudio(c.audio, s, events);
  const f = new Frame();
  // The field places sprites by the camera; other scenes keep the 256-wide layout centered.
  if (s.scene !== 'field') f.ox = uiOffset(p);
  let hdma: HdmaWrite[] = [];
  switch (s.scene) {
    case 'title':
      hdma = drawTitle(s, p, f);
      spritePalettes(c, [TITLE_LETTERS]);
      break;
    case 'field':
      hdma = drawField(s, p, f);
      spritePalettes(c, ['hero', 'villager', 'elder', 'fx']);
      break;
    case 'battle':
      hdma = drawBattle(s, p, f);
      spritePalettes(c, [
        'kael',
        'lyra',
        'bram',
        'fx',
        'enemyA',
        'enemyB',
        'boss',
        DIGIT_COLORS.damage,
      ]);
      void BATTLE_PAL;
      break;
    case 'ending':
      hdma = drawEnding(s, c, f);
      break;
    case 'gameover':
      mode1(p);
      p.mainScreen = LAYER.BG3;
      p.cgram[0] = 0;
      break;
  }
  if (s.scene !== 'title') textPalettes(p);
  if (s.dialog) drawDialog(s, f);
  const { brightness, mosaic } = fadeLevels(s);
  p.brightness = brightness;
  p.mosaicSize = mosaic;
  f.commit(p, hdma);
}

export { present, playAudio };
