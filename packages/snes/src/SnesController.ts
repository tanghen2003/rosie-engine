// The SNES controller: twelve buttons, in the order the hardware shifts them out.
import { buttonSet } from '@rosie-engine/core';

const SNES_BUTTON = {
  B: 1,
  Y: 2,
  Select: 4,
  Start: 8,
  Up: 16,
  Down: 32,
  Left: 64,
  Right: 128,
  A: 256,
  X: 512,
  L: 1024,
  R: 2048,
} as const;

// The controller by name: SNES_PAD.held(input, 'Right'), SNES_PAD.pressed(input, 'A'), ...
const SNES_PAD = buttonSet(SNES_BUTTON);
type SnesButtonName = (typeof SNES_PAD.names)[number];

// A common keyboard layout (the four faces on X Z S A, shoulders on Q W). Bindings are
// host policy; pass your own to InputMapper.
const SNES_KEYBOARD: Readonly<Record<string, number>> = SNES_PAD.bindings({
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  KeyX: 'A',
  KeyZ: 'B',
  KeyS: 'X',
  KeyA: 'Y',
  KeyQ: 'L',
  KeyW: 'R',
  ShiftRight: 'Select',
  Enter: 'Start',
});

// Ids from @rosie-engine/web's STANDARD_GAMEPAD, by position: the SNES has B at the bottom,
// A on the right, Y on the left and X on top, as the standard layout numbers them.
const SNES_GAMEPAD: Readonly<Record<string, number>> = SNES_PAD.bindings({
  'pad-up': 'Up',
  'pad-down': 'Down',
  'pad-left': 'Left',
  'pad-right': 'Right',
  'pad-a': 'B',
  'pad-b': 'A',
  'pad-x': 'Y',
  'pad-y': 'X',
  'pad-l': 'L',
  'pad-r': 'R',
  'pad-select': 'Select',
  'pad-start': 'Start',
});

const SNES_OPPOSITES = [
  [SNES_BUTTON.Up, SNES_BUTTON.Down],
  [SNES_BUTTON.Left, SNES_BUTTON.Right],
] as const;

export { SNES_BUTTON, SNES_PAD, SnesButtonName, SNES_KEYBOARD, SNES_GAMEPAD, SNES_OPPOSITES };
