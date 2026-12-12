// The controller: an NES-shaped pad, defined here so the game needs no console package.
import { buttonSet } from '@rosie-engine/core';

const PAD = buttonSet({ A: 1, B: 2, Select: 4, Start: 8, Up: 16, Down: 32, Left: 64, Right: 128 });

export { PAD };
