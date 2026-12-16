import { AudioSink } from './Output.js';
type AudioCommandState = {
    readonly frame: number;
    readonly music: Readonly<{
        track: string;
        position: number;
        playing: boolean;
    }> | null;
    readonly sfx: Readonly<{
        id: string;
        end: number;
    }> | null;
    readonly mutedChannels: number;
};
declare class AudioSync {
    private readonly sink;
    private readonly fps;
    private track;
    private playing;
    private lastFrame;
    private lastPosition;
    private sfxKey;
    private muted;
    constructor(sink: AudioSink, fps: number);
    apply(audio: AudioCommandState): void;
    reset(): void;
}
export { AudioCommandState, AudioSync };
