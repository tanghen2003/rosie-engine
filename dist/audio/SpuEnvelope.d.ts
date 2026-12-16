type Adsr = {
    attack: number;
    decay: number;
    sustain: number;
    release: number;
    curve?: 'linear' | 'exp';
};
declare const ENV_FULL = 32767, ADSR_MAX_SAMPLES = 441000;
declare const ADSR_HOLD: Adsr;
declare function checkAdsr(a: Adsr): void;
declare function envelopeAt(a: Adsr, t: number, off: number | null): number;
declare function adsrFromRegisters(adsr1: number, adsr2: number): Adsr;
export { Adsr, ADSR_HOLD, ADSR_MAX_SAMPLES, ENV_FULL, adsrFromRegisters, checkAdsr, envelopeAt };
