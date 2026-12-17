declare const ADPCM_BLOCK_BYTES = 16, ADPCM_BLOCK_SAMPLES = 28, ADPCM_END = 1, ADPCM_REPEAT = 2, ADPCM_LOOP_START = 4, ADPCM_MAX_SHIFT = 12;
declare const ADPCM_FILTERS: number;
type AdpcmSample = {
    data: Uint8Array;
    rate: number;
};
type AdpcmState = {
    s1: number;
    s2: number;
};
declare function decodeBlock(data: Uint8Array, block: number, st: AdpcmState, out: Int16Array | number[], at?: number): void;
declare function decodeAdpcm(data: Uint8Array): Int16Array;
type EncodeOptions = {
    rate?: number;
    loopStart?: number;
};
declare function encodeAdpcm(pcm: Int16Array | readonly number[], o?: EncodeOptions): AdpcmSample;
export { AdpcmSample, AdpcmState, EncodeOptions, decodeBlock, decodeAdpcm, encodeAdpcm, ADPCM_BLOCK_BYTES, ADPCM_BLOCK_SAMPLES, ADPCM_END, ADPCM_REPEAT, ADPCM_LOOP_START, ADPCM_MAX_SHIFT, ADPCM_FILTERS, };
