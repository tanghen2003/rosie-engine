// A bot that plays the hollow to the door: Start on the title, then hold Right and jump at
// walls, gaps, spikes and beetles ahead. Reads the state only (like a player reads the
// screen); used by the tests and the golden capture.
import { tileAt } from '@rosie-engine/render2d';
import { MAP, PAD, TILE, solidAt } from '../dist/index.js';

const A = PAD.bit('A'),
  RIGHT = PAD.bit('Right'),
  START = PAD.bit('Start');
const SPIKES = 4;

function createBot() {
  let last = 0;
  return (s) => {
    let held = 0;
    if (s.scene !== 'play') held = last & START ? 0 : START;
    else {
      const h = s.hero;
      held = RIGHT;
      const x = h.x >> 4,
        y = h.y >> 4;
      const col = Math.floor((x + 10) / TILE),
        row = Math.floor((y + 13) / TILE); // the row of the moth's feet
      const wall = solidAt(col, row) || solidAt(col + 1, row) || solidAt(col, row - 1);
      const gap = !solidAt(col + 1, row + 1);
      const spikes = [0, 1, 2].some((d) => tileAt(MAP, col + d, row) === SPIKES);
      const beetle = s.beetles.some(
        (b) =>
          b.alive && (b.x >> 4) - x > 0 && (b.x >> 4) - x < 30 && Math.abs((b.y >> 4) - y) < 16,
      );
      const want = h.onGround && (wall || gap || spikes || beetle);
      // A new press needs a frame with A up; keep it held while rising for a full jump.
      if (want && !(last & A)) held |= A;
      else if (!h.onGround && h.vy < 0 && last & A) held |= A;
    }
    last = held;
    return { held };
  };
}

export { createBot };
