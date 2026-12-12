// Every number that shapes how Firefly Night plays, in one place.
// Units: px = pixels; sub = 1/256 px; velocities in sub per frame, accelerations in sub per
// frame squared. Angles are core's fixed angle units (4096 per turn).

export const SUB = 256;

export const SCREEN = {
  width: 256,
  height: 240,
  hudLines: 16, // scanlines 0-15 show the score line
  groundRow: 26, // tile rows 26-29 are the ground
  groundY: 208, // px: the child's feet rest here
  bushRow: 24, // tile rows 24-25: bushes on the ground
};

// The garden is three screens wide; the view follows the child.
export const WORLD = {
  columns: 96,
  width: 768, // px
};

export const PLAYER = {
  size: 16, // the sprite is 16x16
  gravity: 80,
  jumpSpeed: 1600, // ~62 px apex
  jumpCut: 480, // releasing jump early caps upward speed here
  maxFall: 1700,
  runMax: 448,
  runAccel: { air: 32, ground: 48 },
  runFriction: { air: 12, ground: 64 },
  jumpBufferFrames: 6, // a jump pressed this long before landing still happens
  startX: 376, // px, left edge: the middle of the garden
  minX: 0,
  maxX: 752,
  // The catch box, relative to the sprite's top-left corner: body and jar, not the margins.
  catchBox: { left: 3, right: 15, top: 2, bottom: 16 },
  // The box moths hit: the body only.
  hitBox: { left: 4, right: 12, top: 2, bottom: 16 },
  safeFrames: 90, // after a moth hit the child blinks and cannot be hit again
};

export const FLIES = {
  capacity: 64,
  size: 8,
  lanes: [48, 80, 112, 144], // px: the heights fireflies drift along (sprite top)
  bob: 6, // px: up and down around the lane
  bobStep: { min: 40, range: 40 }, // angle units per frame
  speed: { min: 64, range: 160 }, // sub per frame, either direction
  rise: 160, // sub per frame while settling onto a lane
  turnOneIn: 240, // chance per frame of turning round
  minX: 4,
  maxX: 756,
  glowFrames: 48, // one bright-dim cycle
  sparkFrames: 16,
  sparkCapacity: 8,
};

// The night in three parts (dusk, deep night, before dawn), then the dawn swarm: the last
// BURST.frames of the night. Each part has its own firefly cap, spawn pace, swarms and moths.
// 0 in an `every` means never.
export const NIGHT = [
  { cap: 12, spawnEvery: 30, swarmEvery: 0, mothEvery: 0 },
  { cap: 24, spawnEvery: 18, swarmEvery: 540, mothEvery: 420 },
  { cap: 36, spawnEvery: 12, swarmEvery: 360, mothEvery: 300 },
];
export const BURST = { frames: 20 * 60, cap: 64, spawnEvery: 3, swarmEvery: 240, mothEvery: 360 };

// A swarm: about one firefly in `joinOneIn` moves to the same lane and bobs in step.
export const SWARM = { joinOneIn: 2, spread: 256 };

export const MOTHS = {
  capacity: 3,
  width: 16,
  height: 8,
  lanes: [152, 180], // px: sprite top
  bob: 10,
  bobStep: 64,
  speed: { min: 160, range: 128 },
  life: 600, // frames before a moth leaves for good
  knock: 6, // fireflies knocked out of the jar by a hit
  scatter: { min: 160, range: 192 }, // their speed as they fly out
};

// Bushes on the ground (tile columns of their left half); fireflies come out of them.
export const BUSHES = [4, 16, 26, 38, 50, 62, 74, 88];

// Tall trees: a 2-column trunk from the ground up to a 6x4-tile crown whose top row is
// `top` (negative rows are above the night garden, in the morning sky). Columns are even,
// so trunks and crowns fill whole 16x16 blocks.
export const TREES = [
  { column: 10, top: -14 },
  { column: 32, top: -4 },
  { column: 56, top: -20 },
  { column: 80, top: 2 },
];

export const ROUND = {
  frames: 90 * 60, // one night: 90 seconds
  resultWait: 80, // frames before the result screen accepts a restart
};

// When the night ends the view pans up into the morning sky (`height` px at `up` px a
// frame), and when the next night starts it comes back down (`down` px a frame). The
// panel's "look up" switch pans the same way at any time.
export const SUNRISE = { height: 160, up: 1, down: 2 };

// The CPU budget for slowdown. The engine runs no 6502; each logic frame's work is
// estimated as base + count x weight (core's estimateWorkload) in NES CPU cycles, and a
// frame that does not fit in one video frame's 29780.5 cycles makes a lag frame: the
// picture holds and the game runs slower. These are this game's own estimates, chosen so
// a crowded dawn slows down and a quiet night does not; they are not measured from any
// cartridge. `reserve`: cycles a lag frame still spends on the NMI (sound, OAM copy).
// `knock` / `catch`: one-off work on the frame after a moth hit or a catch.
export const CPU = {
  frameCycles: 29780.5,
  reserve: 2500,
  weights: { base: 10000, flies: 380, moths: 1200, sparks: 250, running: 900 },
  knock: 16000,
  catch: 400,
};
