import { VirtualSpu } from './VirtualSpu.js';
import { SpuBank, SpuSong } from './SpuSong.js';
declare const SEQ_CHANNELS = 16;
type SeqChannel = {
    program: number;
    volume: number;
    expression: number;
    pan: number;
    bend: number;
};
type SeqNote = {
    ch: number;
    key: number;
    velocity: number;
    tone: number;
    voice: number;
    order: number;
};
type SpuSequencerSnapshot = {
    version: number;
    song: string | null;
    loop: boolean;
    priority: number;
    tick: number;
    rest: number;
    tempo: number;
    next: number;
    channels: SeqChannel[];
    notes: SeqNote[];
};
type SpuSequencerPlayOptions = {
    loop?: boolean;
    priority?: number;
};
declare class SpuSequencer {
    readonly spu: VirtualSpu;
    private readonly songs;
    private s;
    constructor(spu: VirtualSpu);
    get song(): string | null;
    get position(): number;
    load(name: string, song: SpuSong, bank: SpuBank): void;
    play(name: string, o?: SpuSequencerPlayOptions): void;
    stop(): void;
    tick(): void;
    private apply;
    private event;
    private control;
    private noteOn;
    private retune;
    private release;
    private sounding;
    snapshot(): SpuSequencerSnapshot;
    restore(data: unknown): void;
}
export { SpuSequencer, SpuSequencerSnapshot, SpuSequencerPlayOptions, SEQ_CHANNELS };
