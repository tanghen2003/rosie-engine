declare const NES_BUTTON: {
    readonly A: 1;
    readonly B: 2;
    readonly Select: 4;
    readonly Start: 8;
    readonly Up: 16;
    readonly Down: 32;
    readonly Left: 64;
    readonly Right: 128;
};
declare const NES_PAD: import("@rosie-engine/core").ButtonSet<"A" | "B" | "Select" | "Start" | "Up" | "Down" | "Left" | "Right">;
type NesButtonName = (typeof NES_PAD.names)[number];
declare const DEFAULT_KEYBOARD: Readonly<Record<string, number>>;
declare const DEFAULT_GAMEPAD: Readonly<Record<string, number>>;
declare const NES_OPPOSITES: readonly [readonly [16, 32], readonly [64, 128]];
export { NES_BUTTON, NES_PAD, NesButtonName, DEFAULT_KEYBOARD, DEFAULT_GAMEPAD, NES_OPPOSITES };
