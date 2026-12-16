import { Adsr } from './SpuEnvelope.js';
type SpuTone = {
    sound: string;
    keyLow?: number;
    keyHigh?: number;
    root?: number;
    fine?: number;
    volume?: number;
    pan?: number;
    adsr?: Adsr;
    reverb?: boolean;
    bendRange?: number;
};
type SpuBank = Readonly<Record<number, readonly SpuTone[]>>;
type SpuSongEvent = {
    at: number;
    ch: number;
    type: 'on';
    key: number;
    velocity: number;
} | {
    at: number;
    ch: number;
    type: 'off';
    key: number;
} | {
    at: number;
    ch: number;
    type: 'program';
    program: number;
} | {
    at: number;
    ch: number;
    type: 'control';
    control: number;
    value: number;
} | {
    at: number;
    ch: number;
    type: 'bend';
    value: number;
} | {
    at: number;
    type: 'tempo';
    tempo: number;
};
type SpuSong = {
    resolution: number;
    tempo: number;
    events: readonly SpuSongEvent[];
    length?: number;
    loop?: {
        start: number;
        end: number;
    };
};
declare function checkSong(song: SpuSong): void;
declare function songLength(song: SpuSong): number;
declare function checkBank(bank: SpuBank, has: (sound: string) => boolean): void;
declare function tonePitch(t: SpuTone, key: number, bend: number): number;
declare function toneVolume(t: SpuTone, velocity: number, volume: number, expression: number, pan: number): [number, number];
export { SpuTone, SpuBank, SpuSongEvent, SpuSong, checkSong, checkBank, songLength, tonePitch, toneVolume, };
