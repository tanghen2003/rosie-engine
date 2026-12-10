// Sends a console's audio command state to an AudioSink, as differences only.
//
// Any console whose sound unit is a command model (one music track with a frame
// position, one sound-effect voice that owns some music channels) exposes this shape:
// the NES VirtualApu and the SNES VirtualSnesAudio both do. Call `apply` once per
// presented frame. Music is restarted only when the track changes, playback starts or
// stops, or the position jumps (restore, seek, skipped frames).
import { AudioSink } from './Output.js';

type AudioCommandState = {
  // Video frames since the console started (advances by one per tick).
  readonly frame: number;
  readonly music: Readonly<{ track: string; position: number; playing: boolean }> | null;
  readonly sfx: Readonly<{ id: string; end: number }> | null;
  // Music channels muted this frame (bit i = channel i of the console).
  readonly mutedChannels: number;
};

class AudioSync {
  private track: string | null = null;
  private playing = false;
  private lastFrame = -1;
  private lastPosition = 0;
  private sfxKey: string | null = null;
  private muted = 0;

  constructor(
    private readonly sink: AudioSink,
    private readonly fps: number,
  ) {
    if (!(fps > 0)) throw new RangeError('fps');
  }

  apply(audio: AudioCommandState): void {
    const m = audio.music;
    const wantTrack = m?.track ?? null,
      wantPlaying = !!m?.playing;
    // Continuous playback: same frame or the next one, with the position following it.
    // Anything else (restore, seek, skipped frames) restarts the music at the new position.
    const step = audio.frame - this.lastFrame;
    const jumped =
      !!m &&
      m.playing &&
      this.playing &&
      (step < 0 || step > 1 || m.position !== this.lastPosition + step);
    if (wantTrack !== this.track || wantPlaying !== this.playing || jumped) {
      if (this.playing) this.sink.stopMusic();
      if (m && wantPlaying) this.sink.startMusic(m.track, m.position / this.fps);
    }
    this.track = wantTrack;
    this.playing = wantPlaying;
    this.lastFrame = audio.frame;
    this.lastPosition = m?.position ?? 0;

    const s = audio.sfx;
    const key = s ? `${s.id}@${s.end}` : null;
    if (key !== this.sfxKey) {
      if (this.sfxKey !== null) this.sink.stopSfx();
      if (s) this.sink.playSfx(s.id, (s.end - audio.frame) / this.fps);
      this.sfxKey = key;
    }
    const muted = audio.mutedChannels;
    if (muted !== this.muted) {
      this.sink.setMutedChannels(muted);
      this.muted = muted;
    }
  }

  // Forget what was sent (after the sink was recreated).
  reset(): void {
    this.track = null;
    this.playing = false;
    this.lastFrame = -1;
    this.lastPosition = 0;
    this.sfxKey = null;
    this.muted = 0;
  }
}

export { AudioCommandState, AudioSync };
