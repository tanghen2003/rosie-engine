// The attacks. Frames: startup (before it can hit), active (it can hit), recovery (after).
// box: [x0, x1, y0, y1] in world units, x forward from the attacker's middle, y up from its
// feet. level: 'mid' is blocked standing or low, 'low' only low, 'high' only standing.
// stun: hit stun and block stun in frames; push: how far the defender slides.
// The special throws a shot (see SHOT in tuning) instead of having a box.

/**
 * @typedef {{ startup: number, active: number, recovery: number, box: number[],
 *   damage: number, chip: number, level: 'mid' | 'low' | 'high', hitStun: number,
 *   blockStun: number, push: number }} Move
 */

/** @type {Record<string, Move>} */
const MOVES = {
  punch: {
    startup: 4,
    active: 3,
    recovery: 9,
    box: [8, 46, 58, 72],
    damage: 7,
    chip: 0,
    level: 'mid',
    hitStun: 15,
    blockStun: 9,
    push: 10,
  },
  kick: {
    startup: 7,
    active: 4,
    recovery: 14,
    box: [12, 58, 32, 52],
    damage: 11,
    chip: 0,
    level: 'mid',
    hitStun: 18,
    blockStun: 11,
    push: 16,
  },
  lowPunch: {
    startup: 4,
    active: 3,
    recovery: 8,
    box: [8, 44, 28, 42],
    damage: 6,
    chip: 0,
    level: 'mid',
    hitStun: 14,
    blockStun: 8,
    push: 8,
  },
  sweep: {
    startup: 7,
    active: 4,
    recovery: 16,
    box: [10, 60, 0, 16],
    damage: 9,
    chip: 0,
    level: 'low',
    hitStun: 18,
    blockStun: 11,
    push: 14,
  },
  // Ends on landing rather than after its recovery.
  airKick: {
    startup: 4,
    active: 40,
    recovery: 0,
    box: [4, 44, 0, 30],
    damage: 10,
    chip: 0,
    level: 'high',
    hitStun: 18,
    blockStun: 10,
    push: 12,
  },
  // The shot it throws hits with these numbers.
  special: {
    startup: 28,
    active: 0,
    recovery: 18,
    box: [0, 0, 0, 0],
    damage: 12,
    chip: 2,
    level: 'mid',
    hitStun: 20,
    blockStun: 12,
    push: 18,
  },
};

export { MOVES };
