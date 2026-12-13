// @ts-check
// The controller by name: a d-pad, Fire (hold for a stream of shots), Bomb and Start.
import { buttonSet } from '@rosie-engine/core';

const PAD = buttonSet({ Up: 1, Down: 2, Left: 4, Right: 8, Fire: 16, Bomb: 32, Start: 64 });

export { PAD };
