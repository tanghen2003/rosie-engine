// @ts-check
// The controller by name. Turning and walking also read analog axes 0 and 1 (left stick).
import { buttonSet } from '@rosie-engine/core';

const PAD = buttonSet({
  Up: 1,
  Down: 2,
  Left: 4,
  Right: 8,
  StrafeL: 16,
  StrafeR: 32,
  LookUp: 64,
  LookDown: 128,
  Mode: 256,
  Next: 512,
  Prev: 1024,
  Split: 2048,
});

export { PAD };
