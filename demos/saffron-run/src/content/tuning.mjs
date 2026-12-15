// @ts-check
// Numbers that set how Saffron Run plays. The desert is a square that repeats without end:
// WORLD units a side. Positions in the simulation are sub-units, SUB per unit. Headings are
// in core's ANGLE_UNITS (4096 a turn), 0 looking north and growing to the east.

const WORLD = 4096;
const SUB = 256;

const SKIFF = {
  radius: 24, // units, for bumping into things
  trail: 8 * SUB, // top speeds in sub-units per frame: on the trail,
  sand: 5 * SUB, // off it,
  wind: 11 * SUB, // and with the wind behind
  gain: 26, // speed gained a frame,
  drag: 10, // lost with nothing held or above the top speed,
  brake: 56, // and lost braking
  turn: 30, // most the heading turns a frame
  grip: 4, // the skiff slides: its motion closes 1 / 2^grip of the gap to its heading a frame
};

const WIND = { full: 240, gate: 80 }; // frames of it, and how many a gate gives

const RUN = {
  laps: 2,
  ready: 150, // frames of countdown
  time: 12 * 60, // frames to begin with,
  gate: 140, // and for each gate
};

const GATE = { half: 104, post: 10 }; // half the width of the way through, and a post's radius

const DEVIL = {
  radius: 30,
  sway: 150, // how far it goes to each side of the trail
  pace: 11, // how fast, in angle units a frame
  spin: 40, // frames a caught skiff turns round and round
  safe: 90, // frames before it can be caught again
};

export { WORLD, SUB, SKIFF, WIND, RUN, GATE, DEVIL };
