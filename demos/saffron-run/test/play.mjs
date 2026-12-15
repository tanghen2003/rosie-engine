// Plays Saffron Run from the bot or from recorded inputs to the end of a run, and 60 frames
// on: the frame count, the last event, and a chain of state hashes and of pictures every 10
// frames. Uses nothing of Node, so browsers run it as well (tests/browsers).
import { GameHarness, fnv32 } from '@rosie-engine/core';
import { SaffronRun, Screen } from '../src/game.mjs';

const LIMIT = 6000,
  TAIL = 60;
const chain = (hash, more) => fnv32(new TextEncoder().encode(hash + more));

/** @param {((s: any) => any) | any[]} source @param {{ view?: object, each?: (h: any, screen: Screen, events: any[]) => void }} [o] */
function play(source, { view = {}, each } = {}) {
  const screen = new Screen();
  Object.assign(screen.view, view);
  const h = new GameHarness(SaffronRun, screen, 1);
  const inputs = [];
  let end = null,
    left = TAIL,
    states = '',
    pictures = '';
  while (left > 0 && h.frame < LIMIT) {
    const input = Array.isArray(source) ? source[h.frame] : source(h.state);
    if (!input) break;
    inputs.push(input);
    const events = h.advance(input);
    end ??= events.find((e) => e.type === 'end') ?? null;
    if (end) left--;
    if (h.frame % 10 === 0) {
      states = chain(states, h.hash());
      pictures = chain(pictures, fnv32(screen.render()));
    }
    each?.(h, screen, events);
  }
  return { frames: h.frame, end, states, pictures, inputs };
}

export { play };
