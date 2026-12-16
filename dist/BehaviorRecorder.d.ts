import { GameModule } from './GameHarness.js';
declare function fnv32(bytes: ArrayLike<number>): string;
declare function recordBehavior<State, Event, Output, Input, Start = number>(game: GameModule<State, Event, Output, Input, Start>, createOutput: () => Output, seed: Start, inputs: readonly Input[], observe: (output: Output, events: readonly Event[], frame: number) => string): string[];
type BehaviorDifference = {
    frame: number;
    expected: string | undefined;
    actual: string | undefined;
};
declare function firstBehaviorDifference(expected: readonly string[], actual: readonly string[]): BehaviorDifference | null;
export { fnv32, recordBehavior, BehaviorDifference, firstBehaviorDifference };
