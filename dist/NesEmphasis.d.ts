type Rgb = readonly number[];
type ColorMask = {
    greyscale?: boolean;
    emphasis?: number;
};
declare const EMPHASIS_ATTENUATION = 209;
declare function maskedIndex(value: number, greyscale?: boolean): number;
declare function maskedColor(system: readonly Rgb[], value: number, mask?: ColorMask): Rgb;
declare function withEmphasis(system: readonly Rgb[]): Rgb[];
export { ColorMask, EMPHASIS_ATTENUATION, maskedIndex, maskedColor, withEmphasis };
