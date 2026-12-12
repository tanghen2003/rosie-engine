import { AudioSink, AudioSync } from '@rosie-engine/core';
import { ActiveSound } from '@rosie-engine/core/retro';
declare const NES_AUDIO_CHANNELS: readonly ["pulse1", "pulse2", "triangle", "noise", "dmc"];
type SfxRequest = {
    id: string;
    priority: number;
    mask: number;
    frames: number;
};
type AudioChannel = (typeof NES_AUDIO_CHANNELS)[number];
declare function channelMask(channels: readonly AudioChannel[]): number;
declare function channelNames(mask: number): AudioChannel[];
type MusicState = {
    track: string;
    position: number;
    playing: boolean;
};
type ApuSnapshot = {
    frame: number;
    music: MusicState | null;
    sfx: ActiveSound<string> | null;
};
declare class VirtualApu {
    private frameCount;
    private musicState;
    private readonly arbiter;
    get frame(): number;
    get music(): Readonly<MusicState> | null;
    get sfx(): ActiveSound<string> | null;
    get mutedChannels(): number;
    tick(): void;
    playMusic(track: string, position?: number): void;
    stopMusic(): void;
    pauseMusic(): void;
    resumeMusic(): void;
    playSfx(request: SfxRequest): boolean;
    stopSfx(only?: string): void;
    snapshot(): ApuSnapshot;
    restore(s: ApuSnapshot): void;
}
export { AudioChannel, channelMask, channelNames, NES_AUDIO_CHANNELS, SfxRequest, MusicState, ApuSnapshot, VirtualApu, AudioSink, AudioSync, };
