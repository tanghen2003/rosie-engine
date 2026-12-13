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

const C = CELL * SUB; // one cell in sub-units

const GUARD = {
  radius: 15 * SUB,
  patrol: 11, // walking speeds, sub-units per frame
  search: 16,
  chase: 28, // a little faster than the player: break the line of sight to get away
  turn: 160,
  fov: 520, // half the view angle (about 46 degrees)
  range: 5 * C, // how far a guard notices a standing player
  rangeLow: (7 * C) / 2, // and one who keeps low
  tallSight: 100, // cells at least this tall hide a standing player; lower ones only hide a low one
  look: 100, // frames a guard looks around at a patrol point
  scan: 160, // frames a guard looks around where it heard or saw something
  lost: 120, // frames a chasing guard goes without seeing the player before searching
  notice: 18, // suspicion at which a guard goes to look
  alarm: 72, // suspicion at which it gives chase
  catch: 26 * SUB, // a guard this close catches the player
  hear: (5 * C) / 2, // footsteps of a walking player carry this far (keeping low is silent)
};

const LIGHT = {
  radius: 40 * SUB, // the searchlight's spot on the ground
};

const RUN = {
  caughtFrames: 120, // the caught screen, before the run goes back to the checkpoint
};

export { SUB, CELL, CELL_SHIFT, PLAYER, CAMERA, GUARD, LIGHT, RUN };
