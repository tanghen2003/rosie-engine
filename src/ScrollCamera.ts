// Screen-segment scrolling helpers. Positions are integer pixels unless noted.
//
// A segment is a run of consecutive screens [first, last] that the camera may
// scroll through. Games decide how segments connect; these helpers only follow,
// clamp and interpolate.
type ScreenSegment = { first: number; last: number };

type FollowOptions = {
  screenSize: number;
  // Target offset inside the screen. Moving forward past it, or backward
  // before it, scrolls the camera by the target's displacement.
  pivot: number;
};

function clampToSegment(cam: number, segment: ScreenSegment, screenSize: number): number {
  return Math.max(segment.first * screenSize, Math.min(segment.last * screenSize, cam));
}

// Moves the camera by the target's displacement once the target has crossed the
// pivot in its direction of travel. There is no snap back to the pivot.
function followAxis(
  cam: number,
  oldPos: number,
  newPos: number,
  segment: ScreenSegment,
  options: FollowOptions,
): number {
  const delta = newPos - oldPos,
    onScreen = newPos - cam;
  if ((delta > 0 && onScreen >= options.pivot) || (delta < 0 && onScreen < options.pivot)) {
    cam += delta;
  }
  return clampToSegment(cam, segment, options.screenSize);
}

// Fixed-point linear travel over a number of steps, 16-bit wrapping.
// step is clamped to [0, steps]. When clearFractionAtEnd is set, the final
// position drops its low 8 bits.
type FixedTravelOptions = { perStep: number; steps: number; clearFractionAtEnd?: boolean };

function fixedPointTravel(
  start: number,
  dir: -1 | 1,
  step: number,
  options: FixedTravelOptions,
): number {
  const n = Math.max(0, Math.min(options.steps, step));
  const value = (start + dir * options.perStep * n) & 0xffff;
  return n === options.steps && options.clearFractionAtEnd ? value & 0xff00 : value;
}

// Elapsed frames → progress through a transition that starts after a delay.
function transitionStep(elapsed: number, delay: number, steps: number): number {
  return Math.max(0, Math.min(steps, elapsed - delay));
}

export {
  ScreenSegment,
  FollowOptions,
  FixedTravelOptions,
  clampToSegment,
  followAxis,
  fixedPointTravel,
  transitionStep,
};
