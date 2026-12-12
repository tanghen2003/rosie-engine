function clampToSegment(cam, segment, screenSize) {
    return Math.max(segment.first * screenSize, Math.min(segment.last * screenSize, cam));
}
// Moves the camera by the target's displacement once the target has crossed the
// pivot in its direction of travel. There is no snap back to the pivot.
function followAxis(cam, oldPos, newPos, segment, options) {
    const delta = newPos - oldPos, onScreen = newPos - cam;
    if ((delta > 0 && onScreen >= options.pivot) || (delta < 0 && onScreen < options.pivot)) {
        cam += delta;
    }
    return clampToSegment(cam, segment, options.screenSize);
}
function fixedPointTravel(start, dir, step, options) {
    const n = Math.max(0, Math.min(options.steps, step));
    const value = (start + dir * options.perStep * n) & 0xffff;
    return n === options.steps && options.clearFractionAtEnd ? value & 0xff00 : value;
}
// Elapsed frames → progress through a transition that starts after a delay.
function transitionStep(elapsed, delay, steps) {
    return Math.max(0, Math.min(steps, elapsed - delay));
}
export { clampToSegment, followAxis, fixedPointTravel, transitionStep, };
