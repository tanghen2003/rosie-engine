import { GameHarness, GameModule, HarnessSnapshot, InputTape } from './GameHarness.js';
type ReplaySessionOptions<State, Event, Output, Input, Start = number> = {
    game: GameModule<State, Event, Output, Input, Start>;
    output: Output;
    createOutput: () => Output;
    seed: Start;
    frameMs: number;
    readInput: () => Input;
    idleInput: Input;
    isRunStart?: (events: readonly Event[]) => boolean;
    isRunEnd?: (events: readonly Event[]) => boolean;
    endTail?: number;
    rewind?: {
        every: number;
        keep: number;
    };
    onFrame?: (events: readonly Event[], harness: GameHarness<State, Event, Output, Input, Start>) => void;
    now?: () => number;
};
type VerifyResult<Start = number> = {
    frames: number;
    ms: number;
    divergence: number;
    finalHash: string | null;
    seed: Start;
};
type ReplayResult = {
    frames: number;
    matched: number;
    compared: number;
    finalHash: string;
};
type VerifyJob<Start = number> = {
    readonly frames: number;
    readonly checked: number;
    step(maxMs: number): VerifyResult<Start> | null;
};
declare class ReplaySession<State, Event, Output, Input, Start = number> {
    private readonly o;
    private live;
    private hashes;
    private points;
    private readonly cuts;
    private readonly driver;
    private current;
    private lastRun;
    private active;
    private speed;
    onReplayEnd: (result: ReplayResult) => void;
    constructor(o: ReplaySessionOptions<State, Event, Output, Input, Start>);
    private record;
    get harness(): GameHarness<State, Event, Output, Input, Start>;
    get rewindable(): number;
    rewind(frames: number): number;
    private dropRunsAfter;
    saveState(): HarnessSnapshot<Input, Start>;
    loadState(s: HarnessSnapshot<Input, Start>): boolean;
    static create<State, Event, Output, Input, Start = number>(options: ReplaySessionOptions<State, Event, Output, Input, Start>): Promise<ReplaySession<State, Event, Output, Input, Start>>;
    hashAt(index: number): string | undefined;
    get hashCount(): number;
    get lastHash(): string | undefined;
    get recordBytes(): number;
    get seed(): Start;
    get output(): Output;
    get activeHarness(): GameHarness<State, Event, Output, Input, Start>;
    get replaying(): {
        frame: number;
        hash: string;
    } | null;
    get canWatch(): boolean;
    pump(now: number): number;
    verify(): VerifyResult<Start>;
    startVerify(): VerifyJob<Start>;
    get replaySpeed(): number;
    set replaySpeed(speed: number);
    private replayDriver;
    private begin;
    startReplay(): boolean;
    playTape(tape: InputTape<Input, Start>, hashes?: readonly string[]): boolean;
    stopReplay(): ReplayResult | null;
}
export { ReplaySession, ReplaySessionOptions, VerifyResult, VerifyJob, ReplayResult };
