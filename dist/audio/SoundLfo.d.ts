type SoundLfo = {
    rate: number;
    pitch?: number;
    level?: number;
};
declare const LFO_RATES: readonly number[];
declare const LFO_CENTS: readonly number[], LFO_DECIBELS: readonly number[];
declare function vibrato(l: Required<SoundLfo> | null, t: number): number;
declare function tremolo(l: Required<SoundLfo> | null, t: number): number;
export { SoundLfo, LFO_CENTS, LFO_DECIBELS, LFO_RATES, tremolo, vibrato };
