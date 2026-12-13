// A bot that tours Moonlit Gallery: at each exhibit it looks a moment, steps through every
// mode, turns split view on, changes mode once in it and turns it off again, then walks
// and turns a little. After the last exhibit it goes back two with Prev (wrapping past
// the first) and walks into a wall. It is a fixed script, so it needs no state.
import { EXHIBITS } from '../src/content/exhibits.mjs';
import { PAD } from '../src/sim/pad.mjs';

// The script as [buttons held, frames] steps; a button press is held for one frame.
function script() {
  /** @type {[number, number][]} */
  const steps = [];
  const wait = (n) => steps.push([0, n]);
  const press = (name) => steps.push([PAD.bit(name), 1], [0, 1]);
  const hold = (name, n) => steps.push([PAD.bit(name), n]);
  EXHIBITS.forEach((ex, i) => {
    if (i > 0) press('Next');
    wait(8);
    for (let m = 0; m < ex.modes.length; m++) {
      press('Mode');
      wait(6);
    }
    press('Split');
    wait(6);
    press('Mode');
    wait(6);
    press('Split');
    hold('Up', 10);
    hold('Right', 8);
    hold('StrafeL', 6);
    hold('LookDown', 4);
    hold('Down', 10);
  });
  press('Prev');
  wait(4);
  press('Next');
  press('Next'); // past the last exhibit: back to the first
  wait(4);
  hold('Up', 160); // into the north wall
  return steps;
}

// Inputs frame by frame, with edges from the change in held buttons, as InputMapper
// records them.
function botInputs() {
  const inputs = [];
  let prev = 0;
  for (const [held, n] of script())
    for (let k = 0; k < n; k++) {
      const edges = [];
      for (let b = 1; b <= 2048; b <<= 1)
        if ((held ^ prev) & b) edges.push({ button: b, down: !!(held & b) });
      prev = held;
      inputs.push({ held, edges });
    }
  return inputs;
}

export { botInputs };
