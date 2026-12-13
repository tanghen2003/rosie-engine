// ROSIE's block ADPCM: compressed samples in the manner of the 32-bit era's sound chips, in a
// format of ROSIE's own. 16-bit mono sound becomes 16-byte blocks of 28 samples:
// - byte 0: the shift (low 4 bits, 0..12) and the prediction filter (high 4 bits, 0..4);
// - byte 1: flags: ADPCM_LOOP_START marks the block a loop restarts at, ADPCM_END the last
//   block, ADPCM_REPEAT with ADPCM_END jumps back to the loop start instead of stopping;
// - bytes 2..15: 28 signed 4-bit values, low nibble first.
// A sample is the 4-bit value scaled up by 12 - shift bits plus a prediction from the two
// before it (one of five integer filters, in 64ths), clamped to 16 bits. Decoding is
// integer only, so every engine hears the same samples. encodeAdpcm picks, per block, the
// filter and shift with the least squared error; it is deterministic too.
// The layout (filters, flags, nibble order) is the one the era's sound chips used, so
// samples already in that format load as they are, without encodeAdpcm, when every block
// has a shift of 0..12 and a filter of 0..4 (VirtualSpu.load refuses other headers).

const ADPCM_BLOCK_BYTES = 16,
  ADPCM_BLOCK_SAMPLES = 28,
  ADPCM_END = 1,
  ADPCM_REPEAT = 2,
  ADPCM_LOOP_START = 4,
  // The largest shift a block may have, and the number of prediction filters.
  ADPCM_MAX_SHIFT = 12;

// Prediction filters: weights of the last sample and the one before, in 64ths.
const FILTERS: readonly (readonly [number, number])[] = [
  [0, 0],
  [60, 0],
  [115, -52],
  [98, -55],
  [122, -60],
];
const ADPCM_FILTERS = FILTERS.length;

// A compressed sample: its blocks and the rate it was recorded at.
type AdpcmSample = { data: Uint8Array; rate: number };

// The two samples before the next one, carried from block to block.
type AdpcmState = { s1: number; s2: number };

const clamp16 = (v: number) => (v < -32768 ? -32768 : v > 32767 ? 32767 : v);

// Decodes block `block` of data into out[at .. at + 27], updating the predictor state.
function decodeBlock(
  data: Uint8Array,
  block: number,
  st: AdpcmState,
  out: Int16Array | number[],
  at = 0,
): void {
  const o = block * ADPCM_BLOCK_BYTES,
    shift = data[o]! & 15,
    [f0, f1] = FILTERS[data[o]! >> 4] ?? FILTERS[0]!;
  let { s1, s2 } = st;
  for (let i = 0; i < ADPCM_BLOCK_SAMPLES; i++) {
    const byte = data[o + 2 + (i >> 1)]!,
      nib = i & 1 ? byte >> 4 : byte & 15,
      raw = ((nib << 28) >> 28) * (1 << (12 - shift));
    const s = clamp16(raw + ((s1 * f0 + s2 * f1 + 32) >> 6));
    out[at + i] = s;
    s2 = s1;
    s1 = s;
  }
  st.s1 = s1;
  st.s2 = s2;
}

// Every sample of a compressed sound, start to end (loops not followed).
function decodeAdpcm(data: Uint8Array): Int16Array {
  const blocks = Math.floor(data.length / ADPCM_BLOCK_BYTES),
    out = new Int16Array(blocks * ADPCM_BLOCK_SAMPLES),
    st = { s1: 0, s2: 0 };
  for (let b = 0; b < blocks; b++) decodeBlock(data, b, st, out, b * ADPCM_BLOCK_SAMPLES);
  return out;
}

type EncodeOptions = {
  rate?: number; // the rate the sound was recorded at (default 22050)
  // A loop: the sound plays on from this sample's block, repeating, until its key is
  // released. Rounded down to a block (28 samples).
  loopStart?: number;
};

// Compresses 16-bit mono samples. The last block is padded with silence.
function encodeAdpcm(pcm: Int16Array | readonly number[], o: EncodeOptions = {}): AdpcmSample {
  const rate = o.rate ?? 22050;
  if (!Number.isInteger(rate) || rate < 1) throw new RangeError(`sample rate ${rate}`);
  const blocks = Math.max(1, Math.ceil(pcm.length / ADPCM_BLOCK_SAMPLES)),
    data = new Uint8Array(blocks * ADPCM_BLOCK_BYTES),
    loop = o.loopStart === undefined ? -1 : Math.floor(o.loopStart / ADPCM_BLOCK_SAMPLES);
  if (o.loopStart !== undefined && (loop < 0 || loop >= blocks))
    throw new RangeError(`loop start ${o.loopStart} is outside the sound`);
  const st = { s1: 0, s2: 0 },
    want = new Array<number>(ADPCM_BLOCK_SAMPLES);
  for (let b = 0; b < blocks; b++) {
    for (let i = 0; i < ADPCM_BLOCK_SAMPLES; i++) want[i] = pcm[b * ADPCM_BLOCK_SAMPLES + i] ?? 0;
    encodeBlock(want, st, data, b);
    let flags = 0;
    if (b === loop) flags |= ADPCM_LOOP_START;
    if (b === blocks - 1) flags |= ADPCM_END | (loop >= 0 ? ADPCM_REPEAT : 0);
    data[b * ADPCM_BLOCK_BYTES + 1] = flags;
  }
  return { data, rate };
}

// Writes block b: the filter and shift whose decoded samples come closest to `want`.
function encodeBlock(want: readonly number[], st: AdpcmState, data: Uint8Array, b: number): void {
  let best = Infinity,
    bestBytes: number[] = [],
    bestState = st;
  for (let f = 0; f < FILTERS.length; f++)
    for (let shift = 0; shift <= 12; shift++) {
      const trial = tryBlock(want, st, f, shift);
      if (trial.error < best)
        [best, bestBytes, bestState] = [trial.error, trial.bytes, trial.state];
    }
  data.set(bestBytes, b * ADPCM_BLOCK_BYTES);
  st.s1 = bestState.s1;
  st.s2 = bestState.s2;
}

// One way to code a block: each value chosen as the nearest the decoder can make.
function tryBlock(
  want: readonly number[],
  st: AdpcmState,
  f: number,
  shift: number,
): { error: number; bytes: number[]; state: AdpcmState } {
  const [f0, f1] = FILTERS[f]!,
    step = 1 << (12 - shift),
    bytes = new Array<number>(ADPCM_BLOCK_BYTES).fill(0);
  bytes[0] = (f << 4) | shift;
  let { s1, s2 } = st,
    error = 0;
  for (let i = 0; i < ADPCM_BLOCK_SAMPLES; i++) {
    const pred = (s1 * f0 + s2 * f1 + 32) >> 6,
      d = want[i]! - pred;
    let n = d >= 0 ? Math.floor((d + (step >> 1)) / step) : -Math.floor((-d + (step >> 1)) / step);
    n = n < -8 ? -8 : n > 7 ? 7 : n;
    const s = clamp16(n * step + pred);
    error += (s - want[i]!) * (s - want[i]!);
    bytes[2 + (i >> 1)]! |= (n & 15) << ((i & 1) * 4);
    s2 = s1;
    s1 = s;
  }
  return { error, bytes, state: { s1, s2 } };
}

export {
  AdpcmSample,
  AdpcmState,
  EncodeOptions,
  decodeBlock,
  decodeAdpcm,
  encodeAdpcm,
  ADPCM_BLOCK_BYTES,
  ADPCM_BLOCK_SAMPLES,
  ADPCM_END,
  ADPCM_REPEAT,
  ADPCM_LOOP_START,
  ADPCM_MAX_SHIFT,
  ADPCM_FILTERS,
};
