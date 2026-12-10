// Virtual SNES sound unit as a command model: which music plays and which sound effect
// owns which of the eight voices, counted in video frames so it is part of the game state.
//
// Like the NES VirtualApu, this does not emulate the SPC700 or the DSP: a host AudioSink
// (Web Audio, a test fake) plays recorded or synthesized music and effects, driven by
// AudioSync from @rosie-engine/core. One music track at a time with a frame position that
// survives pause/resume; one sound-effect voice at a time (a lower-priority request is
// refused, equal or higher replaces it) that mutes the music voices in its mask.
import { SoundArbiter, ActiveSound } from '@rosie-engine/core/retro';

const SNES_VOICES = 8;

type SnesSfxRequest = { id: string; priority: number; frames: number; voices?: number };
type SnesMusicState = { track: string; position: number; playing: boolean };
type SnesAudioSnapshot = {
  frame: number;
  music: SnesMusicState | null;
  sfx: ActiveSound<string> | null;
};

// Voice numbers (0..7) ⇄ the bit mask of SnesSfxRequest.voices and mutedChannels.
function voiceMask(voices: readonly number[]): number {
  let mask = 0;
  for (const v of voices) {
    if (!Number.isInteger(v) || v < 0 || v >= SNES_VOICES) throw new RangeError(`voice ${v}`);
    mask |= 1 << v;
  }
  return mask;
}

class VirtualSnesAudio {
  private frameCount = 0;
  private musicState: SnesMusicState | null = null;
  private readonly arbiter = new SoundArbiter<string>();

  get frame() {
    return this.frameCount;
  }
  get music(): Readonly<SnesMusicState> | null {
    return this.musicState;
  }
  get sfx(): ActiveSound<string> | null {
    return this.arbiter.active;
  }
  // Music voices muted this frame (bit i = voice i).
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

  // Returns false when refused by priority. `voices` defaults to the last two (6 and 7),
  // where SNES games usually kept their effects.
  playSfx(request: SnesSfxRequest): boolean {
    if (!Number.isInteger(request.frames) || request.frames < 1) throw new RangeError('sfx frames');
    const mask = request.voices ?? 0xc0;
    if (!Number.isInteger(mask) || mask < 0 || mask > 0xff) throw new RangeError('sfx voices');
    return this.arbiter.request(
      { id: request.id, priority: request.priority, mask, duration: request.frames },
      this.frameCount,
    ).accepted;
  }
  stopSfx(only?: string): void {
    this.arbiter.stop(only);
  }

  snapshot(): SnesAudioSnapshot {
    const sfx = this.arbiter.active;
    return {
      frame: this.frameCount,
      music: this.musicState ? { ...this.musicState } : null,
      sfx: sfx ? { ...sfx } : null,
    };
  }
  restore(s: SnesAudioSnapshot): void {
    this.frameCount = s.frame;
    this.musicState = s.music ? { ...s.music } : null;
    this.arbiter.restore(s.sfx);
  }
}

export {
  SNES_VOICES,
  SnesSfxRequest,
  SnesMusicState,
  SnesAudioSnapshot,
  voiceMask,
  VirtualSnesAudio,
};
