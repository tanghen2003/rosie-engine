import type { SpuReverbSettings } from '@rosie-engine/poly/audio';
import { CheckedSlot, SoundPatch } from './SoundPatch.js';
import { SoundSequencer, SoundSequencerSnapshot } from './SoundSequencer.js';
import { SoundWave } from './SoundWave.js';
declare const SOUND_SLOTS = 32, SOUND_RATE = 44100, SOUND_BYTES: number;
type SoundNote = Readonly<{
    id: number;
    patch: string;
    key: number;
    volume: number;
    pan: number;
    priority: number;
    channel: number | null;
    on: number;
    off: number | null;
    moved?: Readonly<{
        at: number;
        places: readonly number[];
    }>;
}>;
type SoundState = Readonly<{
    frame: number;
    notes: readonly SoundNote[];
    reverb: Readonly<SpuReverbSettings> | null;
}>;
type SoundSnapshot = SoundState & {
    readonly version: number;
    readonly played: number;
    readonly music: SoundSequencerSnapshot;
};
type SoundPlayOptions = {
    key?: number;
    volume?: number;
    pan?: number;
    priority?: number;
    channel?: number | null;
};
declare class QuadSound {
    readonly fps: 50 | 60;
    readonly samplesPerFrame: number;
    readonly waves: Map<string, {
        loop?: import("./SoundWave.js").SoundLoop | undefined;
        data: Int16Array<ArrayBufferLike> | Int8Array<ArrayBufferLike>;
        root: number;
        start: number;
        end: number;
    }>;
    readonly patches: Map<string, readonly CheckedSlot[]>;
    readonly music: SoundSequencer;
    private bytes;
    private played;
    private s;
    constructor(o?: {
        fps?: 50 | 60;
    });
    get state(): SoundState;
    get bytesUsed(): number;
    get slotsUsed(): number;
    load(name: string, wave: SoundWave): void;
    define(name: string, patch: SoundPatch): void;
    private claim;
    setReverb(r: SpuReverbSettings | null): void;
    play(patch: string, o?: SoundPlayOptions): number;
    private makeRoom;
    private slotsOf;
    isPlaying(id: number): boolean;
    release(id: number): void;
    stop(id: number): void;
    setKey(id: number, key: number): void;
    setVolume(id: number, volume: number, pan?: number): void;
    private change;
    step(slot: CheckedSlot, key: number): number;
    placeOf(slot: CheckedSlot, n: SoundNote, i: number, t: number): number;
    private endOf;
    tick(): void;
    snapshot(): SoundSnapshot;
    restore(data: unknown): void;
}
export { QuadSound, SoundNote, SoundState, SoundSnapshot, SoundPlayOptions, SOUND_SLOTS, SOUND_RATE, SOUND_BYTES, };
