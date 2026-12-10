// One logic frame: fades, the message window, then the current scene's rules.
import { FrameInput } from '@rosie-engine/core';
import { SNES_PAD } from '@rosie-engine/snes';
import { START_POS } from '../content/maps.js';
import { TEXT } from '../content/data.js';
import { GameEvent, State, newGame } from './state.js';
import { say, updateDialog } from './dialog.js';
import { answerInn, updateField } from './field.js';
import { updateBattle } from './battle.js';
import { startFade, updateFade } from './scene.js';

// Frames before the title accepts Start (so a held button does not skip it).
const TITLE_DELAY = 30;
const CREDITS_DELAY = 150;

function step(s: State, input: FrameInput): GameEvent[] {
  const before = s.scene;
  const events = run(s, input);
  if (before !== 'battle' && s.scene === 'battle') events.push({ type: 'battle', begins: true });
  if (before === 'battle' && s.scene !== 'battle') events.push({ type: 'battle', begins: false });
  return events;
}

function run(s: State, input: FrameInput): GameEvent[] {
  const events: GameEvent[] = [];
  s.frame++;
  s.sceneT++;
  if (updateFade(s)) return events;

  if (s.dialog) {
    const done = updateDialog(s, input, events);
    if (!done) return events;
    if (done.choice?.id === 'inn') answerInn(s, done.choice.cursor === 0, events);
    else if (done.after === 'boss')
      startFade(s, { scene: 'battle', group: ['boss'], boss: true }, true);
    else if (done.after === 'gameOver') startFade(s, { scene: 'title' });
    return events;
  }

  switch (s.scene) {
    case 'title':
      if (s.sceneT > TITLE_DELAY && SNES_PAD.anyPressed(input, ['Start', 'A'])) {
        events.push({ type: 'sfx', id: 'confirm' });
        newGame(s);
        startFade(s, {
          scene: 'field',
          map: START_POS.map,
          x: START_POS.x,
          y: START_POS.y,
          facing: START_POS.facing,
        });
      }
      break;
    case 'field':
      if (!s.flags.introShown) {
        s.flags.introShown = true;
        say(s, TEXT.intro);
        break;
      }
      updateField(s, input, events);
      break;
    case 'battle': {
      const r = updateBattle(s, input, events);
      if (r === 'won' && s.battle!.boss) {
        s.flags.bossBeaten = true;
        startFade(s, { scene: 'ending' });
      } else if (r === 'won' || r === 'fled') startFade(s, { scene: 'backToField' });
      else if (r === 'lost') startFade(s, { scene: 'gameover' });
      break;
    }
    case 'ending':
      s.credits++;
      if (s.credits > CREDITS_DELAY && SNES_PAD.anyPressed(input, ['Start', 'A']))
        startFade(s, { scene: 'title' });
      break;
    case 'gameover':
      break;
  }
  return events;
}

export { step, TITLE_DELAY, CREDITS_DELAY };
