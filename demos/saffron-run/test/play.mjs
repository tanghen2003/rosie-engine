// Plays Saffron Run from the bot or from recorded inputs to the end of a run, and 60 frames
// on: the frame count, the last event, and chains of hashes: of the state and the picture
// every 10 frames, and of every frame's sound. Uses nothing of Node, so browsers run it as well (tests/browsers).
import { GameHarness, fnv32 } from '@rosie-engine/core';
import { SoundMixer } from '@rosie-engine/quad/audio';
import { SaffronRun, Screen } from '../src/game.mjs';

const LIMIT = 6000,
  TAIL = 60;
const chain = (hash, more) => fnv32(new TextEncoder().encode(hash + more));

/** @param {((s: any) => any) | any[]} source @param {{ view?: object, each?: (h: any, screen: Screen, events: any[]) => void, hear?: (pcm: Int16Array, screen: Screen) => void }} [o] */
function play(source, { view = {}, each, hear } = {}) {
  const screen = new Screen();
  Object.assign(screen.view, view);
  const h = new GameHarness(SaffronRun, screen, 1);
  const inputs = [];
  let end = null,
    left = TAIL,
    states = '',
    pictures = '',
    sound = '';
  const mixer = new SoundMixer(screen.sound);
  // Two channels of 16 bits, as bytes.
  screen.onSound = () => {
    const pcm = mixer.mix();
    sound = chain(sound, fnv32(new Uint8Array(pcm.buffer)));
    hear?.(pcm, screen);
  };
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
  return { frames: h.frame, end, states, pictures, sound, inputs };
}

export { play };
