// @ts-check
// Numbers that set how Harbor Night plays. Positions in the simulation are sub-units:
// SUB per world unit, CELL world units per map cell.

const SUB = 16;
const CELL = 64;
const CELL_SHIFT = 10; // log2(CELL * SUB)

const PLAYER = {
  radius: 15 * SUB, // half the side of the player's square footprint
  walk: 26, // sub-units per frame
  crouch: 12,
  turn: 256, // most the facing turns in one frame (ANGLE_UNITS per turn)
};

const CAMERA = {
  ease: 3, // the camera closes 1 / 2^ease of the gap to its target each frame
  lead: 24, // frames of movement the camera looks ahead
  // Closest the camera target comes to the map's edges, in sub-units.
  marginX: 5 * CELL * SUB,
  marginTop: (7 * CELL * SUB) / 2,
  marginBottom: (9 * CELL * SUB) / 2,
};

export { SUB, CELL, CELL_SHIFT, PLAYER, CAMERA };
