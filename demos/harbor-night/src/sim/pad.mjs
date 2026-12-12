// @ts-check
// The controller by name. Movement also reads analog axes 0 and 1 (left stick) when set.
import { buttonSet } from '@rosie-engine/core';

const PAD = buttonSet({ Up: 1, Down: 2, Left: 4, Right: 8, Crouch: 16, Action: 32, Start: 64 });

export { PAD };
