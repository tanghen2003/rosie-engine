// Message windows: pages typed out a character per frame, an optional Yes/No choice.
import { FrameInput } from '@rosie-engine/core';
import { SNES_PAD } from '@rosie-engine/snes';
import { Dialog, GameEvent, State } from './state.js';

function say(
  s: State,
  pages: readonly string[],
  after: Dialog['after'] = 'none',
  choice: Dialog['choice'] = null,
) {
  s.dialog = { pages: [...pages], page: 0, chars: 0, choice, after };
}

// Advances the open dialog. Returns the finished dialog when it closes this frame.
function updateDialog(s: State, input: FrameInput, events: GameEvent[]): Dialog | null {
  const d = s.dialog;
  if (!d) return null;
  const text = d.pages[d.page]!;
  const fast = SNES_PAD.held(input, 'A') || SNES_PAD.held(input, 'B');
  if (d.chars < text.length) {
    d.chars = Math.min(text.length, d.chars + (fast ? 3 : 1));
    if (SNES_PAD.pressed(input, 'A') && d.chars > 2) d.chars = text.length;
    return null;
  }
  const last = d.page === d.pages.length - 1;
  if (last && d.choice) {
    const c = d.choice;
    if (SNES_PAD.pressed(input, 'Up') || SNES_PAD.pressed(input, 'Down')) {
      c.cursor = (c.cursor + 1) % c.options.length;
      events.push({ type: 'sfx', id: 'cursor' });
    }
    if (SNES_PAD.pressed(input, 'B')) c.cursor = c.options.length - 1;
    if (!SNES_PAD.anyPressed(input, ['A', 'B'])) return null;
    events.push({ type: 'sfx', id: 'confirm' });
    s.dialog = null;
    return d;
  }
  if (!SNES_PAD.anyPressed(input, ['A', 'B'])) return null;
  if (last) {
    s.dialog = null;
    return d;
  }
  d.page++;
  d.chars = 0;
  events.push({ type: 'sfx', id: 'cursor' });
  return null;
}

export { say, updateDialog };
