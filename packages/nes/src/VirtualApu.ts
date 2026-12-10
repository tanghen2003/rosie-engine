// Virtual NES sound unit: which music plays and which sound effect owns which channels,
// measured in video frames so it is deterministic and part of the game state.
//
// This is a command model for recorded audio (music stems plus effect samples), not a
// waveform emulator. An AudioSink adapter (Web Audio or a test fake) turns state changes
// into playback; see `AudioSync`.
//
// - One music track at a time, with a frame position that survives pause/resume.
// - One sound effect voice: a lower-priority request is refused, equal or higher
//   replaces it (SoundArbiter). While active it mutes the music channels in its mask.
import { AudioSink } from '@rosie-engine/core';
import { SoundArbiter, ActiveSound } from '@rosie-engine/core/retro';

const NES_AUDIO_CHANNELS = ['pulse1', 'pulse2', 'triangle', 'noise', 'dmc'] as const;

type SfxRequest = { id: string; priority: number; mask: number; frames: number };
type AudioChannel = (typeof NES_AUDIO_CHANNELS)[number];

// Channel names ⇄ the bit mask used by SfxRequest.mask and mutedChannels
// (bit i = NES_AUDIO_CHANNELS[i]).
function channelMask(channels: readonly AudioChannel[]): number {
  let mask = 0;
  for (const c of channels) {
    const i = NES_AUDIO_CHANNELS.indexOf(c);
    if (i < 0) throw new RangeError(`audio channel ${String(c)}`);
    mask |= 1 << i;
  }
  return mask;
}
function channelNames(mask: number): AudioChannel[] {
  return NES_AUDIO_CHANNELS.filter((_, i) => (mask & (1 << i)) !== 0);
}
type MusicState = { track: string; position: number; playing: boolean };
type ApuSnapshot = { frame: number; music: MusicState | null; sfx: ActiveSound<string> | null };

class VirtualApu {
  private frameCount = 0;
  private musicState: MusicState | null = null;
  private readonly arbiter = new SoundArbiter<string>();

  get frame() {
    return this.frameCount;
  }
  get music(): Readonly<MusicState> | null {
    return this.musicState;
  }
  get sfx(): ActiveSound<string> | null {
    return this.arbiter.active;
  }
  // Music channels muted this frame (bit i = NES_AUDIO_CHANNELS[i]).
  get mutedChannels(): number {
    return this.arbiter.ownedChannels(this.frameCount);
  }

  // Advance one video frame: music position moves, finished effects end.
  tick(): void {
    this.frameCount++;
    if (this.musicState?.playing) this.musicState.position++;
    this.arbiter.refresh(this.frameCount);
  }

  playMusic(track: string, position = 0): void {
    if (!Number.isInteger(position) || position < 0) throw new RangeError('music position');
    this.musicState = { track, position, playing: true };
  }
  stopMusic(): void {
    this.musicState = null;
  }
  pauseMusic(): void {
    if (this.musicState) this.musicState.playing = false;
  }
  resumeMusic(): void {
    if (this.musicState) this.musicState.playing = true;
  }

  // Returns false when refused by priority.
  playSfx(request: SfxRequest): boolean {
    if (!Number.isInteger(request.frames) || request.frames < 1) throw new RangeError('sfx frames');
    return this.arbiter.request(
      { id: request.id, priority: request.priority, mask: request.mask, duration: request.frames },
      this.frameCount,
    ).accepted;
  }
  stopSfx(only?: string): void {
    this.arbiter.stop(only);
  }

  snapshot(): ApuSnapshot {
    const sfx = this.arbiter.active;
    return {
      frame: this.frameCount,
      music: this.musicState ? { ...this.musicState } : null,
      sfx: sfx ? { ...sfx } : null,
    };
  }
  restore(s: ApuSnapshot): void {
    this.frameCount = s.frame;
    this.musicState = s.music ? { ...s.music } : null;
    this.arbiter.restore(s.sfx);
  }
}

// Playback side: AudioSink (from @rosie-engine/core, re-exported here).

// Sends only the differences between the APU state and what the sink last received.
// Call once per presented frame. Music is restarted only when the track changes,
// playback starts or stops, or the position jumps (restore, seek, skipped frames).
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

  apply(apu: VirtualApu): void {
    const m = apu.music;
    const wantTrack = m?.track ?? null,
      wantPlaying = !!m?.playing;
    // Continuous playback: same frame or the next one, with the position following it.
    // Anything else (restore, seek, skipped frames) restarts the music at the new position.
    const step = apu.frame - this.lastFrame;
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
    this.lastFrame = apu.frame;
    this.lastPosition = m?.position ?? 0;

    const s = apu.sfx;
    const key = s ? `${s.id}@${s.end}` : null;
    if (key !== this.sfxKey) {
      if (this.sfxKey !== null) this.sink.stopSfx();
      if (s) this.sink.playSfx(s.id, (s.end - apu.frame) / this.fps);
      this.sfxKey = key;
    }
    const muted = apu.mutedChannels;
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

export {
  AudioChannel,
  channelMask,
  channelNames,
  NES_AUDIO_CHANNELS,
  SfxRequest,
  MusicState,
  ApuSnapshot,
  VirtualApu,
  AudioSink,
  AudioSync,
};
