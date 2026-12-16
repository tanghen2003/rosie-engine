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
export {};
