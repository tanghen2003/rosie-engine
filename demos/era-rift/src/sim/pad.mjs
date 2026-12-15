// @ts-check
// The demo's buttons: walk, jump, the two that move the rift, and the switch between the
// rift and the mixed picture.
import { buttonSet } from '@rosie-engine/core';

const PAD = buttonSet({ Left: 1, Right: 2, Jump: 4, RiftLeft: 8, RiftRight: 16, Mix: 32 });

export { PAD };
