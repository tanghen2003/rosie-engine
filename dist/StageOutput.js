// A render2d game's output with sound: a Stage to draw into and a sound unit that keeps
// the sound commands (VirtualApu from @rosie-engine/nes, VirtualSnesAudio from
// @rosie-engine/snes, or any audio command state with snapshot / restore). The game's
// present draws into `stage` and starts music and effects on `audio` (and calls its tick()
// once per frame); snapshots keep the sound state, so rewind and replays sound right; a
// host plays it with AudioSync.apply(output.audio), as for a console.
//
// The sound units stay command models (which track, which effect, which channels are
// muted), measured in frames; nothing here mixes audio.
import { snapshotVersion, } from '@rosie-engine/core';
const STAGE_OUTPUT_SNAPSHOT_VERSION = 1;
class StageOutput {
    constructor(stage, audio) {
        this.stage = stage;
        this.audio = audio;
    }
    get width() {
        return this.stage.width;
    }
    get height() {
        return this.stage.height;
    }
    // The Stage's picture (see Stage.render).
    render() {
        return this.stage.render();
    }
    // The sound state only: a Stage holds nothing between frames.
    snapshot() {
        return { version: STAGE_OUTPUT_SNAPSHOT_VERSION, audio: this.audio.snapshot() };
    }
    restore(data) {
        snapshotVersion(data, STAGE_OUTPUT_SNAPSHOT_VERSION, 'Stage output');
        this.audio.restore(data.audio);
    }
}
export { StageOutput };
