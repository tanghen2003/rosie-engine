import { FrameInput } from './FrameInput.js';
type ButtonLayout = Readonly<Record<string, number>>;
interface ButtonSet<Name extends string> {
    readonly names: readonly Name[];
    bit(name: Name): number;
    mask(names: readonly Name[]): number;
    namesOf(mask: number): Name[];
    held(input: FrameInput | number, name: Name): boolean;
    pressed(input: FrameInput | number, name: Name): boolean;
    released(input: FrameInput | number, name: Name): boolean;
    anyHeld(input: FrameInput | number, names: readonly Name[]): boolean;
    anyPressed(input: FrameInput | number, names: readonly Name[]): boolean;
    axis(input: FrameInput | number, negative: Name, positive: Name): -1 | 0 | 1;
    bindings(map: Readonly<Record<string, Name>>): Record<string, number>;
}
declare function buttonSet<const L extends ButtonLayout>(layout: L): ButtonSet<Extract<keyof L, string>>;
export { ButtonLayout, ButtonSet, buttonSet };
