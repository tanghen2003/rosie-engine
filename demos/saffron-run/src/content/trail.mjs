// @ts-check
// The caravan trail as data: the corners [x, z] (east, north) its closed curve is pulled to.
// A gate stands at the middle of every bend.
const CORNERS = [
  [700, 1100],
  [600, 2300],
  [1100, 3400],
  [2100, 3500],
  [2450, 2600],
  [3300, 2500],
  [3600, 1500],
  [2900, 700],
  [2050, 1250],
  [1400, 500],
];
const TRAIL_HALF = 92; // half the trail's width

// Dust devils: the gate each comes after, and how far on (sixteenths of a bend).
const DEVILS = [
  [2, 12],
  [5, 10],
  [8, 12],
];

// Stones on the trail: gate, sixteenths of a bend after it, and units to the right of its middle.
const TRAIL_STONES = [
  [0, 9, 44],
  [3, 8, -40],
  [4, 8, 46],
  [6, 9, -44],
  [7, 8, 40],
];

export { CORNERS, TRAIL_HALF, DEVILS, TRAIL_STONES };
