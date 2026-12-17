interface GameModule<State, Event, Output, Input = number, Start = number> {
    prepare?(start: Start): Promise<void>;
    init(start: Start): State;
    step(state: State, input: Input): readonly Event[];
    present(state: State, events: readonly Event[], output: Output): void;
    snapshot(state: State): unknown;
    restore?(data: unknown): State;
}
type InputTape<Input = number, Start = number> = {
    seed: Start;
    inputs: Input[];
};
declare const HARNESS_SNAPSHOT_VERSION = 1;
type HarnessSnapshot<Input = number, Start = number> = {
    version?: number;
    seed: Start;
    frame: number;
    state: unknown;
    inputs: Input[];
    tapeStart?: number;
    output?: unknown;
};
type StepFailure<Input = number> = {
    frame: number;
    input: Input;
    error: unknown;
};
declare function prepareGame<Start>(game: {
    prepare?(start: Start): Promise<void>;
}, start: Start): Promise<void>;
declare function isPrepared<Start>(game: {
    prepare?(start: Start): Promise<void>;
}, start: Start): boolean;
declare class GameHarness<State, Event, Output, Input = number, Start = number> {
    private readonly game;
    private readonly output;
    private current;
    private frameCount;
    private readonly inputs;
    private tapeStart;
    private failed;
    private readonly start;
    constructor(game: GameModule<State, Event, Output, Input, Start>, output: Output, start?: Start);
    static create<State, Event, Output, Input = number, Start = number>(game: GameModule<State, Event, Output, Input, Start>, output: Output, start?: Start): Promise<GameHarness<State, Event, Output, Input, Start>>;
    get seed(): Start;
    get frame(): number;
    get state(): State;
    get failure(): StepFailure<Input> | null;
    private requireSound;
    get tape(): InputTape<Input, Start>;
    inputAt(index: number): Input | undefined;
    get tapeBytes(): number;
    advance(input: Input, onStepped?: (events: readonly Event[]) => void): readonly Event[];
    private stepOrFail;
    hash(): string;
    snapshot(options?: {
        tape?: boolean;
    }): HarnessSnapshot<Input, Start>;
    rewindTo(s: HarnessSnapshot<Input, Start>): void;
    static restore<State, Event, Output, Input = number, Start = number>(game: GameModule<State, Event, Output, Input, Start>, output: Output, s: HarnessSnapshot<Input, Start>): GameHarness<State, Event, Output, Input, Start>;
    static replay<State, Event, Output, Input = number, Start = number>(game: GameModule<State, Event, Output, Input, Start>, output: Output, start: Start, frames: number, inputAt: (index: number) => Input | undefined): GameHarness<State, Event, Output, Input, Start>;
}
declare function replayHashes<State, Event, Output, Input = number, Start = number>(game: GameModule<State, Event, Output, Input, Start>, tape: InputTape<Input, Start>): string[];
declare function firstDivergence(expected: readonly string[], actual: readonly string[]): number;
type FrameCallback<State, Event, Output, Input, Start = number> = (events: readonly Event[], harness: GameHarness<State, Event, Output, Input, Start>) => void;
declare class RealtimeDriver<State, Event, Output, Input = number, Start = number> {
    private harness;
    private readonly frameMs;
    private readonly readInput;
    private readonly onFrame?;
    private clock;
    constructor(harness: GameHarness<State, Event, Output, Input, Start>, frameMs: number, readInput: () => Input, onFrame?: FrameCallback<State, Event, Output, Input, Start> | undefined);
    get current(): GameHarness<State, Event, Output, Input, Start>;
    pump(now: number): number;
    attach(harness: GameHarness<State, Event, Output, Input, Start>): void;
}
export { HARNESS_SNAPSHOT_VERSION, FrameCallback, GameModule, InputTape, HarnessSnapshot, StepFailure, GameHarness, replayHashes, firstDivergence, prepareGame, isPrepared, RealtimeDriver, };
