type ScreenSegment = {
    first: number;
    last: number;
};
type FollowOptions = {
    screenSize: number;
    pivot: number;
};
declare function clampToSegment(cam: number, segment: ScreenSegment, screenSize: number): number;
declare function followAxis(cam: number, oldPos: number, newPos: number, segment: ScreenSegment, options: FollowOptions): number;
type FixedTravelOptions = {
    perStep: number;
    steps: number;
    clearFractionAtEnd?: boolean;
};
declare function fixedPointTravel(start: number, dir: -1 | 1, step: number, options: FixedTravelOptions): number;
declare function transitionStep(elapsed: number, delay: number, steps: number): number;
export { ScreenSegment, FollowOptions, FixedTravelOptions, clampToSegment, followAxis, fixedPointTravel, transitionStep, };
