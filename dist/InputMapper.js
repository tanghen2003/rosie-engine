// Physical inputs (key codes, gamepad buttons, touch zones: any string id) → a button bitmask.
// Several physical inputs may map to the same button; a button is held while any of them is.
// Analog axes (setAxis) are passed through: a frame carries their values at sampling time.
// It also records, in order, every button change and host command since the last
// `sampleFrame()`, so a tap shorter than one frame is not lost.
import { AXIS_MAX, AXIS_MIN } from './FrameInput.js';
class InputMapper {
    constructor(bindings) {
        this.bindings = bindings;
        this.held = new Set();
        this.edges = [];
        this.commands = [];
        this.axisValues = [];
    }
    // Changing bindings while keys are held records the resulting button changes.
    rebind(bindings) {
        const before = this.mask;
        this.bindings = bindings;
        this.recordChange(before);
    }
    press(id) {
        const before = this.mask;
        this.held.add(id);
        this.recordChange(before);
    }
    release(id) {
        const before = this.mask;
        this.held.delete(id);
        this.recordChange(before);
    }
    // For focus loss: browsers do not send key-up events to a hidden page. Centers every axis.
    releaseAll() {
        const before = this.mask;
        this.held.clear();
        this.axisValues = [];
        this.recordChange(before);
    }
    // An analog axis, already quantized: an integer from AXIS_MIN to AXIS_MAX (0 is center).
    setAxis(index, value) {
        if (!Number.isInteger(index) || index < 0 || index > 255)
            throw new RangeError('axis index');
        if (!Number.isInteger(value) || value < AXIS_MIN || value > AXIS_MAX)
            throw new RangeError('axis value');
        while (this.axisValues.length <= index)
            this.axisValues.push(0);
        this.axisValues[index] = value;
    }
    // Current axis values; trailing centered axes are left out, so all-centered is [].
    get axes() {
        const a = [...this.axisValues];
        while (a.length && a[a.length - 1] === 0)
            a.pop();
        return a;
    }
    // Host command for the next sampled frame (e.g. 'reset').
    command(name) {
        if (!name)
            throw new RangeError('command name');
        this.commands.push(name);
    }
    // The frame's input: current held mask and axes, plus the changes and commands since the
    // last call. `axes` is left out while every axis is centered.
    sampleFrame() {
        const frame = { held: this.mask };
        if (this.edges.length)
            frame.edges = this.edges;
        if (this.commands.length)
            frame.commands = this.commands;
        const axes = this.axes;
        if (axes.length)
            frame.axes = axes;
        this.edges = [];
        this.commands = [];
        return frame;
    }
    recordChange(before) {
        const after = this.mask;
        const changed = (before ^ after) >>> 0;
        for (let bit = 1; bit !== 0 && bit <= changed; bit = (bit << 1) >>> 0)
            if (changed & bit)
                this.edges.push({ button: bit, down: (after & bit) !== 0 });
    }
    get mask() {
        let m = 0;
        for (const id of this.held)
            m |= this.bindings[id] ?? 0;
        return m >>> 0;
    }
}
function inputEdges(previous, current) {
    return { pressed: current & ~previous, released: previous & ~current };
}
// Drops both directions of an opposing pair held together (e.g. left+right).
function cancelOpposites(mask, pairs) {
    for (const [a, b] of pairs)
        if (mask & a && mask & b)
            mask &= ~(a | b);
    return mask;
}
export { InputMapper, inputEdges, cancelOpposites };
