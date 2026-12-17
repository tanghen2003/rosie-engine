declare class InputLog<Input> {
    private kinds;
    private values;
    private readonly others;
    private n;
    get length(): number;
    push(input: Input): void;
    at(index: number): Input | undefined;
    truncate(length: number): void;
    toArray(): Input[];
    get byteLength(): number;
}
declare class HashLog {
    private words;
    private readonly others;
    private n;
    get length(): number;
    push(hash: string): void;
    at(index: number): string | undefined;
    truncate(length: number): void;
    get byteLength(): number;
}
export { InputLog, HashLog };
