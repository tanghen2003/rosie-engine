type ApuRegion = 'ntsc' | 'pal';
declare const LENGTH_TABLE: number[];
declare const DUTY_TABLE: number[][];
declare const TRIANGLE_TABLE: number[];
declare const NOISE_PERIODS: Record<ApuRegion, readonly number[]>;
declare const DMC_RATES: Record<ApuRegion, readonly number[]>;
declare const CPU_HZ: Record<ApuRegion, number>;
declare const FRAME_CYCLES_X2: Record<ApuRegion, number>;
declare const FRAME_STEPS: {
    4: number[];
    5: number[];
};
declare const FRAME_LENGTH: {
    4: number;
    5: number;
};
declare const HALF_STEPS: number[];
declare const PULSE_MIX: number[];
declare const TND_MIX: number[];
export { ApuRegion, LENGTH_TABLE, DUTY_TABLE, TRIANGLE_TABLE, NOISE_PERIODS, DMC_RATES, CPU_HZ, FRAME_CYCLES_X2, FRAME_STEPS, FRAME_LENGTH, HALF_STEPS, PULSE_MIX, TND_MIX, };
