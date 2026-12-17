import { SpuSong } from '@rosie-engine/poly/audio';
import type { QuadSound } from './QuadSound.js';
type SoundTone = {
    patch: string;
    keyLow?: number;
    keyHigh?: number;
    key?: number;
    volume?: number;
    pan?: number;
};
type SoundBank = Readonly<Record<number, readonly SoundTone[]>>;
type Channel = {
    program: number;
    volume: number;
    expression: number;
    pan: number;
    bend: number;
};
type SequencerNote = {
    ch: number;
    key: number;
    velocity: number;
    program: number;
    tone: number;
    id: number;
};
type SoundSequencerSnapshot = {
    version: number;
    song: string | null;
    loop: boolean;
    priority: number;
    tick: number;
    rest: number;
    tempo: number;
    next: number;
    channels: Channel[];
    notes: SequencerNote[];
};
declare class SoundSequencer {
    private readonly sound;
    private readonly songs;
    private s;
    constructor(sound: QuadSound);
    get song(): string | null;
    get position(): number;
    load(name: string, song: SpuSong, bank: SoundBank): void;
    private checkTone;
    play(name: string, o?: {
        loop?: boolean;
        priority?: number;
    }): void;
    stop(): void;
    tick(): void;
    private apply;
    private event;
    private control;
    private press;
    private retune;
    private letGo;
    snapshot(): SoundSequencerSnapshot;
    restore(data: unknown): void;
}
export { SoundSequencer, SoundSequencerSnapshot, SoundTone, SoundBank };
