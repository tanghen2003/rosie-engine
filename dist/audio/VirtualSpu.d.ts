import { AdpcmSample } from './BlockAdpcm.js';
import { Adsr } from './SpuEnvelope.js';
declare const SPU_VOICES = 24, SPU_RATE = 44100, SOUND_RAM: number;
type SpuVoice = {
    sound: string;
    pitch: number;
    volume: [number, number];
    adsr: Adsr;
    reverb: boolean;
    priority: number;
    on: number;
    order: number;
    off: number | null;
    seg?: {
        at: number;
        pos: number;
    };
};
type SpuPlayOptions = {
    pitch?: number;
    volume?: number | readonly [number, number];
    adsr?: Adsr;
    reverb?: boolean;
    priority?: number;
    voice?: number;
};
type SpuReverbSettings = {
    bytes: number;
    feedback: number;
    mix: number;
};
type SpuMusic = {
    track: string;
    position: number;
    playing: boolean;
};
type SpuSnapshot = {
    version: number;
    frame: number;
    keyed: number;
    voices: (SpuVoice | null)[];
    music: SpuMusic | null;
    reverb: SpuReverbSettings | null;
    last: {
        id: string;
        end: number | null;
    } | null;
};
type SpuOptions = {
    fps?: 50 | 60;
    soundRam?: number;
};
type SoundInfo = {
    sample: AdpcmSample;
    length: number;
    loopStart: number;
};
declare class VirtualSpu {
    readonly fps: number;
    readonly samplesPerFrame: number;
    readonly soundRam: number;
    readonly sounds: Map<string, SoundInfo>;
    private ram;
    private edits;
    private s;
    constructor(o?: SpuOptions);
    get frame(): number;
    get changes(): number;
    get voices(): readonly (Readonly<SpuVoice> | null)[];
    get music(): Readonly<SpuMusic> | null;
    get reverb(): Readonly<SpuReverbSettings> | null;
    get ramUsed(): number;
    load(name: string, sample: AdpcmSample): void;
    private claim;
    setReverb(r: SpuReverbSettings | null): void;
    play(sound: string, o?: SpuPlayOptions): number;
    private pick;
    setPitch(voice: number, pitch: number): void;
    setVolume(voice: number, volume: number | readonly [number, number]): void;
    keyOff(voice: number): void;
    stop(voice: number): void;
    private endFrame;
    tick(): void;
    playMusic(track: string, position?: number): void;
    stopMusic(): void;
    audioState(): {
        frame: number;
        music: SpuMusic | null;
        sfx: {
            id: string;
            end: number;
        } | null;
        mutedChannels: number;
    };
    snapshot(): SpuSnapshot;
    restore(data: unknown): void;
}
declare function voicePosition(v: Readonly<SpuVoice>, step: number, t: number): number;
declare function pitchStep(pitch: number, rate: number): number;
export { VirtualSpu, SpuVoice, SpuPlayOptions, SpuReverbSettings, SpuMusic, SpuSnapshot, SpuOptions, SoundInfo, pitchStep, voicePosition, SPU_VOICES, SPU_RATE, SOUND_RAM, };
