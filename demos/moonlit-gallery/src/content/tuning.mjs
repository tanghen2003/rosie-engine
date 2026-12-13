// @ts-check
// Numbers that set how Moonlit Gallery moves. Positions in the simulation are sub-units:
// SUB per world unit, CELL world units per map cell. The gallery is a row of bays, one
// exhibit each, BAY_COLS cells apart (a dividing wall and six open cells).

const SUB = 16;
const CELL = 64;
const CELL_SHIFT = 10; // log2(CELL * SUB)
const BAY_COLS = 7;
const BAYS = 9;
const ROWS = 10;

const WALK = {
  radius: 12 * SUB, // half the side of the visitor's square footprint
  speed: 40, // sub-units per frame forward or back
  strafe: 32,
  turn: 28, // angle units per frame (4096 a turn)
  look: 16,
  pitchMax: 700, // how far the view tips up or down
};

const EYE = 56; // eye height above the floor, world units
const WALL_HEIGHT = 160;

export { SUB, CELL, CELL_SHIFT, BAY_COLS, BAYS, ROWS, WALK, EYE, WALL_HEIGHT };
