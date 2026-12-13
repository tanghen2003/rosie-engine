// @ts-check
// The controller by name: a d-pad, two attack buttons and Start.
import { buttonSet } from '@rosie-engine/core';

const PAD = buttonSet({ Up: 1, Down: 2, Left: 4, Right: 8, Punch: 16, Kick: 32, Start: 64 });

export { PAD };
