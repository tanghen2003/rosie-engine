// What a game's output (the `Output` of a GameModule) can offer to hosts and tools,
// independent of the hardware it models.
//
// - RasterOutput: a picture of fixed size as RGBA bytes (width * height * 4), so a host can
//   draw any console (NES, a future 16-bit one, or a game's own renderer) the same way.
// - SnapshottableOutput: an output that can save and restore itself, so GameHarness
//   snapshots include it (needed when `present` writes only changes).
// - AudioSink: the playback side of a music + sound-effect command model. A host adapter
//   (Web Audio, a test fake) implements it; the console's audio state drives it.
// - PcmSource: a console's sample-accurate sound as PCM (a DSP or synth model), which a
//   host sink (web's PcmStreamSink) streams. Consoles implement it without importing web.

interface RasterOutput {
  readonly width: number;
  readonly height: number;
  // RGBA, row by row, width * height * 4 bytes. May reuse one buffer between calls.
  render(): Uint8ClampedArray;
  // Width / height of one pixel when shown (default 1, square): 0.5 for a picture whose
  // pixels are half as wide as tall (hi-res), 2 for twice as wide (interlace).
  readonly pixelAspect?: number;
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

// Sound as 16-bit stereo PCM at `sampleRate`. After seekMusic(track, frame) the music
// voices are those that playing `track` from frame 0 gives at video frame `frame` (null
// stops the music); state that does not follow from the song alone (echo and reverb
// buffers, filter history) may start empty, and a playing sound effect goes on. startSfx
// starts a sound effect with `framesLeft` video frames to go (null stops it);
// setMutedChannels as AudioSink's. render writes the next `count` samples into
// left[0..count) and right[0..count).
interface PcmSource {
  readonly sampleRate: number;
  seekMusic(track: string | null, frame: number): void;
  startSfx(id: string | null, framesLeft: number): void;
  setMutedChannels(mask: number): void;
  render(left: Int16Array, right: Int16Array, count: number): void;
}

export { RasterOutput, SnapshottableOutput, AudioSink, PcmSource };
