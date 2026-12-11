// A render2d game's output with sound: a Stage to draw into and a sound unit that keeps
// the sound commands (VirtualApu from @rosie-engine/nes, VirtualSnesAudio from
// @rosie-engine/snes, or any audio command state with snapshot / restore). The game's
// present draws into `stage` and starts music and effects on `audio` (and calls its tick()
// once per frame); snapshots keep the sound state, so rewind and replays sound right; a
// host plays it with AudioSync.apply(output.audio), as for a console.
//
// The sound units stay command models (which track, which effect, which channels are
// muted), measured in frames; nothing here mixes audio.
import {
  AudioCommandState,
  RasterOutput,
  SnapshottableOutput,
  snapshotVersion,
} from '@rosie-engine/core';
import { Stage } from './Stage.js';

type SoundUnit = AudioCommandState & {
  snapshot(): unknown;
  restore(data: unknown): void;
};

const STAGE_OUTPUT_SNAPSHOT_VERSION = 1;

class StageOutput<A extends SoundUnit> implements RasterOutput, SnapshottableOutput {
  constructor(
    readonly stage: Stage,
    readonly audio: A,
  ) {}
  get width(): number {
    return this.stage.width;
  }
  get height(): number {
    return this.stage.height;
  }
  // The Stage's picture (see Stage.render).
  render(): Uint8ClampedArray {
    return this.stage.render();
  }
  // The sound state only: a Stage holds nothing between frames.
  snapshot(): { version: number; audio: unknown } {
    return { version: STAGE_OUTPUT_SNAPSHOT_VERSION, audio: this.audio.snapshot() };
  }
  restore(data: unknown): void {
    snapshotVersion(data, STAGE_OUTPUT_SNAPSHOT_VERSION, 'Stage output');
    this.audio.restore((data as { audio: unknown }).audio);
  }
}

export { StageOutput, SoundUnit };
