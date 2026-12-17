import { PlaneUnit } from './PlaneUnit.js';
import { QuadProcessor } from './QuadProcessor.js';
type QuadLimits = {
    resolution?: {
        sizes: readonly (readonly [number, number])[];
    };
    commands?: {
        limit: number;
    };
    fill?: {
        limit: number;
        mixed?: number;
    };
    coordinates?: true;
    codes?: true;
    planeMemory?: {
        limit: number;
    };
    planeAccess?: true;
    reduction?: true;
    rotationData?: true;
};
type QuadRuleName = keyof QuadLimits;
type QuadViolation = {
    rule: QuadRuleName;
    count: number;
    message: string;
    x?: number;
    y?: number;
};
type QuadFrame = {
    sprites: QuadProcessor;
    planes: PlaneUnit;
};
declare const QUAD_SIZES: (readonly [number, number])[];
declare const QUAD_LIMITS_STRICT: QuadLimits;
declare const QUAD_LIMITS_LOOSE: QuadLimits;
declare function quadViolations({ sprites, planes }: QuadFrame, L: QuadLimits): QuadViolation[];
export { QuadLimits, QuadRuleName, QuadViolation, QuadFrame, QUAD_LIMITS_STRICT, QUAD_LIMITS_LOOSE, QUAD_SIZES, quadViolations, };
