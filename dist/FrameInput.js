const AXIS_MIN = -128;
const AXIS_MAX = 127;
function isAxisValue(n) {
    return Number.isInteger(n) && n >= AXIS_MIN && n <= AXIS_MAX;
}
function isSingleBit(n) {
    return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0 && n <= 0x80000000;
}
// Throws a RangeError describing the first problem; returns the input unchanged.
function validateFrameInput(input) {
    if (typeof input !== 'object' || input === null)
        throw new RangeError('frame input');
    if (!Number.isInteger(input.held) || input.held < 0)
        throw new RangeError('frame input held');
    if (input.edges !== undefined && !Array.isArray(input.edges))
        throw new RangeError('frame input edges');
    if (input.commands !== undefined && !Array.isArray(input.commands))
        throw new RangeError('frame input commands');
    for (const e of input.edges ?? [])
        if (!isSingleBit(e.button) || typeof e.down !== 'boolean')
            throw new RangeError('frame input edge');
    for (const c of input.commands ?? [])
        if (typeof c !== 'string' || !c)
            throw new RangeError('frame input command');
    if (input.axes !== undefined) {
        if (!Array.isArray(input.axes))
            throw new RangeError('frame input axes');
        for (const a of input.axes)
            if (!isAxisValue(a))
                throw new RangeError('frame input axis');
    }
    return input;
}
// Buttons that went down / up at least once during the frame (taps count as both).
function frameEdgeMasks(input) {
    let pressed = 0, released = 0;
    for (const e of input.edges ?? []) {
        if (e.down)
            pressed |= e.button;
        else
            released |= e.button;
    }
    return { pressed, released };
}
// One axis of a frame, AXIS_MIN..AXIS_MAX; 0 when the frame has no such axis. A plain
// number (a held mask) has no axes.
function frameAxis(input, index) {
    return typeof input === 'number' ? 0 : (input.axes?.[index] ?? 0);
}
// Version-1 tape (held masks) → frame inputs. Edges come from mask changes, lowest bit first,
// releases before presses; the previous mask before frame 0 is `initial`.
function framesFromHeldMasks(masks, initial = 0) {
    let prev = initial;
    return masks.map((held) => {
        if (!Number.isInteger(held) || held < 0)
            throw new RangeError('input mask');
        const edges = [];
        const released = (prev & ~held) >>> 0, pressed = (held & ~prev) >>> 0;
        for (let bit = 1; bit !== 0 && bit <= released; bit = (bit << 1) >>> 0)
            if (released & bit)
                edges.push({ button: bit, down: false });
        for (let bit = 1; bit !== 0 && bit <= pressed; bit = (bit << 1) >>> 0)
            if (pressed & bit)
                edges.push({ button: bit, down: true });
        prev = held;
        return edges.length ? { held, edges } : { held };
    });
}
// Frame inputs → held masks (drops taps and commands; for comparing with version-1 tapes).
function heldMasks(frames) {
    return frames.map((f) => f.held);
}
export { AXIS_MIN, AXIS_MAX, validateFrameInput, frameAxis, frameEdgeMasks, framesFromHeldMasks, heldMasks, };
