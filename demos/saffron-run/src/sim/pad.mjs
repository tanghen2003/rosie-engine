// @ts-check
// The controller by name. Steering also reads analog axis 0 (left stick) when set.
import { buttonSet } from '@rosie-engine/core';

const PAD = buttonSet({ Up: 1, Down: 2, Left: 4, Right: 8, Go: 16, Wind: 32, Start: 64 });

export { PAD };
