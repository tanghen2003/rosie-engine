import { FrameInput } from './FrameInput.js';
declare class InputMapper {
    private bindings;
    private readonly held;
    private edges;
    private commands;
    private axisValues;
    constructor(bindings: Readonly<Record<string, number>>);
    rebind(bindings: Readonly<Record<string, number>>): void;
    press(id: string): void;
    release(id: string): void;
    releaseAll(): void;
    setAxis(index: number, value: number): void;
    get axes(): number[];
    command(name: string): void;
    sampleFrame(): FrameInput;
    private recordChange;
    get mask(): number;
}
declare function inputEdges(previous: number, current: number): {
    pressed: number;
    released: number;
};
declare function cancelOpposites(mask: number, pairs: readonly (readonly [number, number])[]): number;
export { InputMapper, inputEdges, cancelOpposites };
