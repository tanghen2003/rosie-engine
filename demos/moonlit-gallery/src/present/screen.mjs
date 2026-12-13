// @ts-check
// The demo's output: poly's 320x240 BGR555 screen, read by hosts as RGBA (core's
// RasterOutput). The presenter redraws every frame, so there is nothing to snapshot.
import { PolyScreen } from '@rosie-engine/poly';

class Screen extends PolyScreen {
  constructor() {
    super(320, 240);
  }
}

export { Screen };
