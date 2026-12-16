import { GameHarness, GameModule } from './GameHarness.js';
type RollbackMessage<Input> = {
    from: number;
    start: number;
    inputs: Input[];
    acks: number[];
    check?: {
        frame: number;
        hash: string;
    };
};
type RollbackOptions<State, Event, Output, Input, Start = number> = {
    game: GameModule<State, Event, Output, Input[], Start>;
    output: Output;
    start: Start;
    players: number;
    local: number;
    idleInput: Input;
    inputDelay?: number;
    maxRollback?: number;
    checkEvery?: number;
    send: (message: RollbackMessage<Input>) => void;
    onDesync?: (info: {
        frame: number;
        local: string;
        remote: string;
        from: number;
    }) => void;
};
type RollbackStats = {
    rollbacks: number;
    resimulated: number;
    stalls: number;
    checks: number;
};
declare class RollbackSession<State, Event, Output, Input, Start = number> {
    private readonly o;
    private readonly h;
    private readonly known;
    private readonly confirmed;
    private readonly latest;
    private readonly ackFrom;
    private readonly snaps;
    private wrongFrom;
    private readonly delay;
    private readonly maxRollback;
    private readonly checkEvery;
    private checkedTo;
    private readonly hashes;
    private readonly remoteChecks;
    private readonly compared;
    private lastCheck;
    readonly stats: RollbackStats;
    constructor(o: RollbackOptions<State, Event, Output, Input, Start>);
    static create<State, Event, Output, Input, Start = number>(o: RollbackOptions<State, Event, Output, Input, Start>): Promise<RollbackSession<State, Event, Output, Input, Start>>;
    get harness(): GameHarness<State, Event, Output, Input[], Start>;
    get frame(): number;
    get confirmedFrame(): number;
    get predicted(): number;
    private learn;
    private inputsFor;
    private step;
    tick(localInput: Input): boolean;
    receive(m: RollbackMessage<Input>): void;
    private resolve;
    private minRemoteConfirmed;
    private afterFrame;
    private compare;
    private forgetChecks;
    private flush;
}
export { RollbackSession, RollbackOptions, RollbackMessage, RollbackStats };
