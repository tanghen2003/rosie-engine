// What a game's output (the `Output` of a GameModule) can offer to hosts and tools,
// independent of the hardware it models.
//
// - RasterOutput: a picture of fixed size as RGBA bytes (width * height * 4), so a host can
//   draw any console (NES, a future 16-bit one, or a game's own renderer) the same way.
// - SnapshottableOutput: an output that can save and restore itself, so GameHarness
//   snapshots include it (needed when `present` writes only changes).
// - AudioSink: the playback side of a music + sound-effect command model. A host adapter
//   (Web Audio, a test fake) implements it; the console's audio state drives it.

interface RasterOutput {
  readonly width: number;
  readonly height: number;
  // RGBA, row by row, width * height * 4 bytes. May reuse one buffer between calls.
  render(): Uint8ClampedArray;
}

type SnapshottableOutput = { snapshot(): unknown; restore(data: unknown): void };

// Times are in seconds; the sink owns the real audio clock. `setMutedChannels` takes a
// bit per music channel (the console defines the channel order).
interface AudioSink {
  startMusic(track: string, offsetSeconds: number): void;
  stopMusic(): void;
  playSfx(id: string, remainingSeconds: number): void;
  stopSfx(): void;
  setMutedChannels(mask: number): void;
}

export { RasterOutput, SnapshottableOutput, AudioSink };
