// NES video-frame accounting. No CPU or PPU emulation.
//
// Counts published frames (normal and busy) and serviced audio boundaries, and
// advances one game-defined state value per frame. The step function belongs to
// the game; the clock only decides when it runs and when its result is unknown.
const NES_NTSC_FRAME_MS = 1000 / 60.0988;
const NES_PAL_FRAME_MS = 1000 / 50.007;
class NesFrameClock {
    constructor(initial, step) {
        this.initial = initial;
        this.step = step;
        this.videoFrames = 0;
        this.normalFrames = 0;
        this.busyFrames = 0;
        this.audioBoundaries = 0;
        // Set when a frame was published with unknown step input.
        this.stateUncertain = false;
        this.state = initial;
    }
    reset(preserveState = false) {
        this.videoFrames = this.normalFrames = this.busyFrames = this.audioBoundaries = 0;
        if (!preserveState)
            this.state = this.initial;
        this.stateUncertain = false;
    }
    // input=null marks the step input as unknown; the state is left unchanged.
    publish(busy, input, audioServiced = true) {
        this.videoFrames++;
        if (busy)
            this.busyFrames++;
        else
            this.normalFrames++;
        if (audioServiced)
            this.audioBoundaries++;
        if (input === null)
            this.stateUncertain = true;
        else
            this.state = this.step(this.state, input);
    }
}
// NTSC CPU cycles per video frame (341 * 262 - 0.5 dots / 3).
const NES_NTSC_CPU_CYCLES_PER_FRAME = 29780.5;
export { NES_NTSC_CPU_CYCLES_PER_FRAME, NES_NTSC_FRAME_MS, NES_PAL_FRAME_MS, NesFrameClock, };
