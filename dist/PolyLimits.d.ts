type CheckRule = {
    mode: 'check';
};
type LimitMode = 'check' | 'enforce';
type LimitRule = {
    mode: LimitMode;
};
type FillWeights = {
    texture: number;
    semi: number;
};
type PolyLimits = {
    resolution?: CheckRule & {
        sizes: readonly (readonly [number, number])[];
    };
    primitives?: LimitRule & {
        limit: number;
    };
    fill?: CheckRule & {
        limit: number;
        weights?: FillWeights;
    };
    polygonSize?: LimitRule & {
        width: number;
        height: number;
    };
    screenRange?: LimitRule & {
        min: number;
        max: number;
    };
    textureSize?: CheckRule & {
        max: number;
    };
    extensions?: CheckRule;
    keptPicture?: CheckRule;
    vram?: CheckRule & {
        double?: boolean;
    };
};
type PolyRuleName = keyof PolyLimits;
type PolyViolation = {
    rule: PolyRuleName;
    count: number;
    message: string;
    x?: number;
    y?: number;
};
declare const DISPLAY_SIZES: readonly (readonly [number, number])[];
declare const DEFAULT_WEIGHTS: FillWeights;
declare const POLY_LIMITS_STRICT: PolyLimits;
declare const POLY_LIMITS_HARDWARE: PolyLimits;
declare const POLY_LIMITS_LOOSE: PolyLimits;
declare const FILL_TEXTURE = 1, FILL_SEMI = 2;
export { PolyLimits, LimitMode, PolyRuleName, PolyViolation, FillWeights, DEFAULT_WEIGHTS, POLY_LIMITS_STRICT, POLY_LIMITS_HARDWARE, POLY_LIMITS_LOOSE, DISPLAY_SIZES, FILL_TEXTURE, FILL_SEMI, };
