type Rgb = readonly [number, number, number] | readonly number[];
/** @deprecated Legacy, kept for existing games; use setPalettes / setBackgroundPalette / setSpritePalette / writePaletteEntries on VirtualPpu. */
declare class NesPaletteRam {
    readonly shadow: Uint8Array;
    readonly visible: Uint8Array;
    uploads: number;
    constructor(initial?: ArrayLike<number>);
    publish(lag?: boolean): boolean;
    backgroundColor(index: number): number;
    spriteColor(attr: number, index: number): number;
    backgroundKey(): string;
    backgroundRGBA(indices: ArrayLike<number>, system: readonly Rgb[], out: Uint8ClampedArray): void;
}
declare class PaletteCycler {
    private readonly delay;
    private readonly offset;
    readonly frames: Uint8Array[];
    index: number;
    delayCounter: number;
    constructor(frames: readonly ArrayLike<number>[], delay: number, offset?: number);
    get variant(): number;
    private advanced;
    wait(shadow: Uint8Array, frozen?: boolean): boolean;
    setEverywhere(shadow: Uint8Array, entry: number, value: number): void;
}
export { Rgb, NesPaletteRam, PaletteCycler };
