// Numbers that set how Lantern Duel plays. Distances are in world units unless named
// `...Sub`; the simulation keeps positions in sub-units (SUB per world unit) so slow
// speeds stay whole numbers. Heights grow upward from the floor (0).

const SUB = 16;

// The court: fighters stay within `half` of the middle and at most `maxGap` apart.
const ARENA = { half: 300, wall: 284, maxGap: 270, startGap: 150 };

// The rules of a match.
const MATCH = {
  hp: 100,
  roundsToWin: 2,
  roundFrames: 60 * 60, // a 60 second round
  introFrames: 110, // "ROUND n" then "FIGHT"
  endFrames: 170, // after a KO or time up
  winPose: 50, // the winner celebrates this long after the end starts
  resultWait: 60, // the result screen ignores Start this long
  freezeHit: 6, // both fighters stop for a moment when a hit lands
  freezeBlock: 3,
  drainStep: 1, // the red part of a health bar falls this much a frame
  bufferFrames: 6, // a button pressed while busy is kept this long
  motionFrames: 14, // each step of down, down-forward, forward must follow this soon
};

// Bodies: half the pushbox width, and hurt boxes [x0, x1, y0, y1] around the feet.
const BODY = {
  push: 20,
  stand: [-15, 15, 0, 86],
  crouch: [-17, 17, 0, 54],
  air: [-14, 14, 6, 76],
};

// Movement in sub-units per frame (and per frame per frame for gravity).
const MOVE = { walk: 38, back: 28, jumpUp: 116, jumpSide: 38, gravity: 6, hitLift: 48 };

// The fireball: speed in sub-units a frame, box half width, height range, how long it flies.
const SHOT = { speed: 72, half: 12, y0: 40, y1: 62, life: 120, spawnAt: 28 };

export { SUB, ARENA, MATCH, BODY, MOVE, SHOT };
