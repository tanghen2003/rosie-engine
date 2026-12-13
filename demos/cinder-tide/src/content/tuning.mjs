// Cinder Tide's numbers: the screen, the glider, the shots and bombs, the foes, the two
// bosses and the run. Positions in the state are in 1/16 pixel (SUB), angles in core's
// ANGLE_UNITS (4096 per turn), times in frames at 60 per second.

const SUB = 16;

// The picture and the part of it the glider may fly in; the sea starts at the horizon.
const VIEW = { w: 320, h: 240, top: 22, bottom: 228, left: 10, right: 300, horizon: 150 };

const PLAYER = {
  speed: 36, // sub per frame
  hit: 3, // pixels: the core that bullets must touch
  startX: 56,
  startY: 112,
  fireGap: 6, // frames between volleys while Fire is held
  invuln: 150, // frames of safety after coming back
  respawn: 70, // frames between losing a glider and the next one
  lives: 3,
  bombs: 2,
};

const SHOT = { speed: 176, damage: 1, hw: 8, hh: 3 };
// The level-4 lance: a short beam pulse that hits everything in a band ahead.
const LANCE = { gap: 14, damage: 3, hh: 6, frames: 6 };
const BOMB = { frames: 60, damage: 30, max: 5, bulletScore: 10 };
const LEVEL_MAX = 4;
const BULLET = { hit: 3, speed: 40 };

// Per kind: half sizes of the hit box (pixels), hit points, score.
const FOES = {
  dart: { hw: 6, hh: 6, hp: 2, score: 100 },
  moth: { hw: 7, hh: 7, hp: 5, score: 200 },
  kite: { hw: 14, hh: 8, hp: 18, score: 500 },
  barge: { hw: 14, hh: 6, hp: 20, score: 400 },
};

const SPINDLE = { hp: 260, score: 5000, hit: 22, leave: 1800, x: 236 };
const WARDEN = { hp: 800, armHp: 90, score: 20000, armScore: 3000, hit: 22, leave: 3600, x: 246 };
const WARDEN_LASER = { every: 320, charge: 60, fire: 90, hh: 8 };

const RUN = { continueFrames: 600, overFrames: 360, clearFrames: 420, dyingFrames: 150 };
const CLEAR_BONUS = { life: 5000, bomb: 2000 };

export {
  SUB,
  VIEW,
  PLAYER,
  SHOT,
  LANCE,
  BOMB,
  LEVEL_MAX,
  BULLET,
  FOES,
  SPINDLE,
  WARDEN,
  WARDEN_LASER,
  RUN,
  CLEAR_BONUS,
};
