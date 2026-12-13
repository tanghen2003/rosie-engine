// @ts-check
// Who and what watches the harbour. Positions are map cells (column, row); a route is a
// loop of cell centers that a guard walks, stopping to look around at each one.
// Searchlights sweep along a fixed path: the center plus (ax, ay) cells times the sine and
// cosine of the frame times `speed` (ANGLE_UNITS per frame).

/** @typedef {{ route: number[][], facing: number }} GuardDef */
/** @type {GuardDef[]} */
const GUARDS = [
  // The west warehouse: round the room past the crates.
  {
    route: [
      [1, 3],
      [9, 3],
      [9, 7],
      [1, 7],
    ],
    facing: 0,
  },
  // The yard's north side, by the exit gate.
  {
    route: [
      [12, 2],
      [16, 2],
    ],
    facing: 0,
  },
  // The yard's south side, in front of the containers.
  {
    route: [
      [22, 6],
      [16, 6],
    ],
    facing: 2048,
  },
];

/** @typedef {{ center: number[], ax: number, ay: number, speed: number, phase: number }} LightDef */
/** @type {LightDef[]} */
const SEARCHLIGHTS = [
  // Along the dock, end to end.
  { center: [12, 9.5], ax: 10, ay: 0.4, speed: 9, phase: 0 },
  // Round the yard.
  { center: [18, 5.5], ax: 3.5, ay: 0.8, speed: 7, phase: 1024 },
];

// The cargo manifest the run is for: on the floor in the warehouse's north-west corner.
const MANIFEST = [1, 1];

// Reaching these cells saves the run; picking up the manifest saves it too.
const CHECKPOINTS = [[10, 6]];

export { GUARDS, SEARCHLIGHTS, MANIFEST, CHECKPOINTS };
