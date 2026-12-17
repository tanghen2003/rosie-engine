// Frame-animation and display helpers.
// Draw-before-advance: returns the frame to show now, plus the frame and timer
// for the next call. The frame advances after `duration` calls and wraps at `length`.
function advanceAnimation(frame, timer, duration, length) {
    const shown = frame;
    timer++;
    if (timer >= duration) {
        timer = 0;
        frame = (frame + 1) % length;
    }
    return { shown, frame, timer };
}
// Blink while a countdown is running: hidden on frames where (phase & mask) is set.
// Returns the decremented countdown and whether the object is visible this frame.
function blinkVisibility(countdown, phase, hidden = false, mask = 2) {
    return {
        countdown: Math.max(0, countdown - 1),
        visible: !hidden && !(countdown > 0 && phase & mask),
    };
}
// Splits a value into fixed-size meter segments, first segment first.
// Each element is how many units that segment holds (0..unitsPerSegment).
function meterSegments(value, segments, unitsPerSegment) {
    let remaining = Math.max(0, Math.min(segments * unitsPerSegment, Math.trunc(value)));
    const out = [];
    for (let i = 0; i < segments; i++) {
        const fill = Math.min(unitsPerSegment, remaining);
        out.push(fill);
        remaining -= fill;
    }
    return out;
}
export { advanceAnimation, blinkVisibility, meterSegments };
