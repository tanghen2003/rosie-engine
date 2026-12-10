import { buttonSet } from '@rosie-engine/core';
// Standard controller bits, in the order the hardware shifts them out.
const NES_BUTTON = {
  A: 1,
  B: 2,
  Select: 4,
  Start: 8,
  Up: 16,
  Down: 32,
  Left: 64,
  Right: 128,
} as const;

// The controller by name: NES_PAD.held(input, 'Right'), NES_PAD.pressed(input, 'A'), ...
const NES_PAD = buttonSet(NES_BUTTON);
type NesButtonName = (typeof NES_PAD.names)[number];

// A common keyboard layout. Bindings are host policy; pass your own to InputMapper.
const DEFAULT_KEYBOARD: Readonly<Record<string, number>> = {
  ArrowUp: NES_BUTTON.Up,
  ArrowDown: NES_BUTTON.Down,
  ArrowLeft: NES_BUTTON.Left,
  ArrowRight: NES_BUTTON.Right,
  KeyX: NES_BUTTON.A,
  KeyZ: NES_BUTTON.B,
  ShiftRight: NES_BUTTON.Select,
  Enter: NES_BUTTON.Start,
};

// Standard-mapping gamepad button indices (W3C Gamepad API).
const DEFAULT_GAMEPAD: Readonly<Record<string, number>> = {
  'pad:0': NES_BUTTON.A,
  'pad:2': NES_BUTTON.B,
  'pad:8': NES_BUTTON.Select,
  'pad:9': NES_BUTTON.Start,
  'pad:12': NES_BUTTON.Up,
  'pad:13': NES_BUTTON.Down,
  'pad:14': NES_BUTTON.Left,
  'pad:15': NES_BUTTON.Right,
};

const NES_OPPOSITES = [
  [NES_BUTTON.Up, NES_BUTTON.Down],
  [NES_BUTTON.Left, NES_BUTTON.Right],
] as const;

export { NES_BUTTON, NES_PAD, NesButtonName, DEFAULT_KEYBOARD, DEFAULT_GAMEPAD, NES_OPPOSITES };
