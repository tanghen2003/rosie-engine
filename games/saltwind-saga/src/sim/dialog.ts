// Message windows: pages typed out a character per frame, an optional Yes/No choice.
import { FrameInput } from '@rosie-engine/core';
import { SNES_PAD } from '@rosie-engine/snes';
import { Dialog, GameEvent, State } from './state.js';

// The message window holds DIALOG_LINES lines of DIALOG_WIDTH characters.
const DIALOG_WIDTH = 26;
const DIALOG_LINES = 5;

// Word-wraps each page to the window; a page with too many lines continues on the next.
// A word longer than a line is split.
function layoutPages(pages: readonly string[]): string[] {
  const out: string[] = [];
  for (const page of pages) {
    const lines: string[] = [];
    let line = '';
    for (let word of page.split(/\s+/).filter(Boolean)) {
      while (word.length > DIALOG_WIDTH) {
        if (line) lines.push(line);
        lines.push(word.slice(0, DIALOG_WIDTH));
        word = word.slice(DIALOG_WIDTH);
        line = '';
      }
      if (!line) line = word;
      else if (line.length + 1 + word.length <= DIALOG_WIDTH) line += ' ' + word;
      else {
        lines.push(line);
        line = word;
      }
    }
    if (line || !lines.length) lines.push(line);
    for (let i = 0; i < lines.length; i += DIALOG_LINES)
      out.push(lines.slice(i, i + DIALOG_LINES).join('\n'));
  }
  return out;
}

function say(
  s: State,
  pages: readonly string[],
  after: Dialog['after'] = 'none',
  choice: Dialog['choice'] = null,
) {
  s.dialog = { pages: layoutPages(pages), page: 0, chars: 0, choice, after };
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

export { say, updateDialog, layoutPages, DIALOG_WIDTH, DIALOG_LINES };
